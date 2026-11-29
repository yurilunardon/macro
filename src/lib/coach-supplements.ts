/**
 * The supplements of one day, moved by the coach to fit what the user will eat: the question, the
 * shape of the answer and what of it the app can apply. Only that day changes, through the same
 * per-day time and skip a dose has when moved by hand.
 */
import type { DateKey } from './dates';

/** A dose of the day still to take, as the coach sees it. */
export type DayDose = {
  supplementId: number;
  index: number;
  name: string;
  /** "5 g", "2 capsule". */
  dose: string;
  /** Where it is now for that day. */
  time: string;
  /** What a dose holds and how to take it, from the user's own entry. */
  contents: string | null;
  note: string | null;
};

/** A change the coach proposes: another time, or skipping the dose that day. */
export type DoseMove = {
  supplementId: number;
  index: number;
  name: string;
  dose: string;
  from: string;
  /** The new time; null when the dose is skipped. */
  to: string | null;
  why: string;
};

/** How a dose was before the coach's changes, to put it back. */
export type DoseBefore = { supplementId: number; index: number; time: string | null; skipped: boolean };

/** The last changes applied, kept so "Annulla" can undo them. */
export type CoachSupplementDay = { date: DateKey; moves: DoseMove[]; before: DoseBefore[]; at: string };

export const SUPPLEMENT_DAY_SCHEMA = {
  type: 'OBJECT',
  properties: {
    moves: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          dose: { type: 'STRING' },
          time: { type: 'STRING' },
          skip: { type: 'BOOLEAN' },
          why: { type: 'STRING' },
        },
        required: ['dose', 'why'],
      },
    },
  },
  required: ['moves'],
} as const;

const doseKey = (d: Pick<DayDose, 'supplementId' | 'index'>) => `${d.supplementId}.${d.index}`;

export function supplementDayQuestion(date: DateKey, dayName: string, meals: string, doses: readonly DayDose[], activities: readonly string[]): string {
  return [
    `Sistema gli integratori di ${dayName} (${date}) in base a quello che l’utente mangerà. Rispondi in JSON.`,
    '',
    'COSA MANGERÀ, nelle sue parole:',
    meals.trim(),
    '',
    `ATTIVITÀ DEL GIORNO: ${activities.length > 0 ? activities.join('; ') : 'nessuna, giorno di riposo'}.`,
    '',
    'DOSI DA PRENDERE QUEL GIORNO (codice tra [ ], orario attuale):',
    ...doses.map((d) => `- [${doseKey(d)}] ${d.time} ${d.name} ${d.dose}${d.contents ? ` (contiene: ${d.contents})` : ''}${d.note ? ` (nota dell’utente: ${d.note})` : ''}`),
    '',
    'Per ogni dose che conviene spostare, una voce in moves: dose è il codice tra [ ], time il nuovo orario "HH:MM" vicino al pasto o al momento giusto, why il perché in una frase breve e concreta legata ai suoi pasti (es. creatina con i carboidrati, omega 3 e vitamine liposolubili con un pasto che ha grassi, proteine in polvere solo se mancano).',
    'Se una dose quel giorno non serve, skip true e niente time. Le dosi che vanno bene dove sono non le metti.',
    'Non cambiare le dosi, solo gli orari. Se non c’è niente da cambiare, moves vuoto.',
  ].join('\n');
}

const CLOCK = /^([01]?\d|2[0-3])[:.]([0-5]\d)$/;

/** The coach's answer, kept to what the app can apply: known doses, real times, an actual change. */
export function parseSupplementDay(json: string, doses: readonly DayDose[]): DoseMove[] | null {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }
  const list = (raw as { moves?: unknown })?.moves;
  if (!Array.isArray(list)) return null;
  const byKey = new Map(doses.map((d) => [doseKey(d), d]));
  const moves: DoseMove[] = [];
  const seen = new Set<string>();
  for (const item of list as { dose?: unknown; time?: unknown; skip?: unknown; why?: unknown }[]) {
    const key = typeof item?.dose === 'string' ? item.dose.replace(/[[\]\s]/g, '') : '';
    const dose = byKey.get(key);
    if (!dose || seen.has(key)) continue;
    const why = typeof item.why === 'string' ? item.why.trim() : '';
    const skip = item.skip === true;
    const match = typeof item.time === 'string' ? CLOCK.exec(item.time.trim()) : null;
    const to = match ? `${match[1].padStart(2, '0')}:${match[2]}` : null;
    if (!skip && (to === null || to === dose.time)) continue;
    seen.add(key);
    moves.push({ supplementId: dose.supplementId, index: dose.index, name: dose.name, dose: dose.dose, from: dose.time, to: skip ? null : to, why });
  }
  return moves.sort((a, b) => (a.to ?? '99').localeCompare(b.to ?? '99') || a.from.localeCompare(b.from));
}
