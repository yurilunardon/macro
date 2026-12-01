/**
 * What moving adds to the day's target, on top of a rest day (agreed with the user, 2026-12-01):
 * - a workout the Watch recorded counts its active calories, 70%, and 50% for weights, where the
 *   Watch tends to overstate;
 * - what the Watch did not see (volleyball, played without it; a gym day still ahead or done
 *   without the Watch) counts its type's kcal per hour for its length, marked as an estimate;
 * - a day more active than usual outside the workouts counts 70% of what goes past the usual.
 * A rest-day target already holds an ordinary day's walking: only what goes past it is added.
 */
import type { AgendaItem, ActivityType } from './calendar';

export type WatchWorkout = { start: string; end: string; kcal: number | null; type: string | null };

/** `detail`: where the number comes from, in words, for the day's calorie sheet. */
export type MovementItem = { label: string; kcal: number; estimated: boolean; detail: string };

export type Movement = { items: MovementItem[]; total: number; estimated: boolean };

const STRENGTH = /strength|core|crossTraining|flexibility|pilates|yoga/i;
const WATCH_SHARE = 0.7;
const STRENGTH_SHARE = 0.5;
/** Below this past the usual, a day is a usual day. */
const EXTRA_MARGIN = 100;
/** Gym when its type says nothing. */
const GYM_KCAL_PER_HOUR = 200;

const WATCH_NAMES: Record<string, string> = {
  traditionalStrengthTraining: 'Pesi',
  functionalStrengthTraining: 'Allenamento funzionale',
  coreTraining: 'Core',
  highIntensityIntervalTraining: 'HIIT',
  running: 'Corsa',
  walking: 'Camminata',
  cycling: 'Bici',
  swimming: 'Nuoto',
  volleyball: 'Pallavolo',
  hiking: 'Escursione',
  elliptical: 'Ellittica',
  rowing: 'Vogatore',
  stairClimbing: 'Scale',
  yoga: 'Yoga',
};

export function watchWorkoutName(type: string | null): string {
  return (type && WATCH_NAMES[type]) ?? 'Allenamento';
}

/** "18:02", from an ISO time, as the phone's clock shows it. */
function clock(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** "2 ore", "1 ora", "45 min", "1 h 30". */
function hoursText(minutes: number): string {
  const m = Math.round(minutes);
  if (m < 60) return `${m} min`;
  if (m % 60 === 0) return m === 60 ? '1 ora' : `${m / 60} ore`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}

const at = (date: string, time: string) => new Date(`${date}T${time}:00`).getTime();

function overlaps(a: [number, number], b: [number, number], slack = 30 * 60_000): boolean {
  return a[0] < b[1] + slack && b[0] < a[1] + slack;
}

export function computeMovement(input: {
  agenda: readonly AgendaItem[];
  types: ReadonlyMap<number, ActivityType>;
  gymTypeId: number | null;
  watch: readonly WatchWorkout[];
  /** Active calories of the day outside the Watch's workouts, and the usual for a day; null if unknown. */
  activeOutside: number | null;
  usual: number | null;
  now: Date;
}): Movement {
  const items: MovementItem[] = [];
  const watched = input.watch.map((w) => [Date.parse(w.start), Date.parse(w.end)] as [number, number]);
  const covered = (span: [number, number]) => watched.some((w) => overlaps(w, span));

  for (const w of input.watch) {
    if (w.kcal === null || w.kcal <= 0) continue;
    const strength = Boolean(w.type && STRENGTH.test(w.type));
    const share = strength ? STRENGTH_SHARE : WATCH_SHARE;
    const measured = Math.round(w.kcal);
    items.push({
      label: watchWorkoutName(w.type),
      kcal: Math.round(w.kcal * share),
      estimated: false,
      detail: `${clock(w.start)}–${clock(w.end)} · il Watch ha misurato ${measured} kcal, ${strength ? 'coi pesi ne contiamo metà' : 'ne contiamo il 70%'}`,
    });
  }

  const gymRate = (input.gymTypeId !== null ? input.types.get(input.gymTypeId)?.kcalPerHour : null) ?? GYM_KCAL_PER_HOUR;
  for (const item of input.agenda) {
    if (item.kind === 'workout') {
      // Logged in the app; the Watch, if it was on, already counted it.
      const start = Date.parse(item.workout.startedAt);
      const end = item.workout.endedAt ? Date.parse(item.workout.endedAt) : input.now.getTime();
      if (covered([start, end])) continue;
      // A workout left running counts at most 3 hours.
      const kcal = Math.round((gymRate * Math.min(Math.max(0, end - start), 3 * 3_600_000)) / 3_600_000);
      if (kcal > 0) items.push({ label: item.workout.name, kcal, estimated: true, detail: `senza Watch: ${hoursText((end - start) / 60_000)} × ${gymRate} kcal all’ora` });
      continue;
    }
    if (item.status === 'skipped') continue;
    const o = item.occurrence;
    const type = input.types.get(o.typeId);
    const minutes = o.minutes ?? type?.minutes ?? 60;
    const rate = o.typeId === input.gymTypeId ? gymRate : (type?.kcalPerHour ?? null);
    if (!rate) continue;
    if (o.time) {
      const start = at(o.date, o.time);
      if (covered([start, start + minutes * 60_000])) continue;
    } else if (input.watch.length > 0 && o.typeId === input.gymTypeId) {
      // A gym day with no time and a Watch workout that day: the Watch saw it.
      continue;
    }
    items.push({
      label: o.title ?? type?.name ?? 'Attività',
      kcal: Math.round((rate * minutes) / 60),
      estimated: true,
      detail: `${o.time ? `${o.time} · ` : ''}${hoursText(minutes)} × ${rate} kcal all’ora, senza Watch. Lo cambi in Tipi di attività`,
    });
  }

  if (input.activeOutside !== null && input.usual !== null) {
    const past = input.activeOutside - input.usual - EXTRA_MARGIN;
    if (past > 0) {
      items.push({
        label: 'Più movimento del solito',
        kcal: Math.round(past * WATCH_SHARE),
        estimated: false,
        detail: `il Watch: ${Math.round(input.activeOutside - input.usual)} kcal attive più del solito, ne contiamo il 70% oltre ${EXTRA_MARGIN}`,
      });
    }
  }

  const total = items.reduce((sum, i) => sum + i.kcal, 0);
  return { items, total, estimated: items.some((i) => i.estimated) };
}

/** The rest day's targets plus what moving added: the extra energy goes to carbohydrates. */
export function withMovement<T extends { kcal: number; carbs: number }>(base: T, movement: Movement | null): T {
  if (!movement || movement.total <= 0) return base;
  return { ...base, kcal: base.kcal + movement.total, carbs: base.carbs + Math.round(movement.total / 4) };
}

/**
 * The active calories of each day outside the Watch's workouts, from the samples; and the usual,
 * the average over the days before that have any (at least 5 of the last 14).
 */
export function usualActive(byDay: ReadonlyMap<string, number>, date: string, days: readonly string[]): number | null {
  const before = days.filter((d) => d < date).slice(-14).map((d) => byDay.get(d)).filter((v): v is number => v !== undefined && v > 0);
  if (before.length < 5) return null;
  return before.reduce((a, b) => a + b, 0) / before.length;
}
