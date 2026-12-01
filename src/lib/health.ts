/**
 * Apple Health as Shortcuts hands it over: one line per sample, "start|end|value". The value is a
 * number with or without its unit ("72", "72 bpm", "0,45 kcal"), or words for sleep ("REM",
 * "Profondo", "Core"). Lines that cannot be read are skipped, never guessed.
 */

export type HealthKind =
  | 'heart_rate'
  | 'active_energy'
  | 'resting_energy'
  | 'steps'
  | 'distance'
  | 'exercise_minutes'
  | 'stand_minutes'
  | 'flights'
  | 'sleep'
  | 'resting_heart_rate'
  | 'walking_heart_rate'
  | 'hrv'
  | 'oxygen'
  | 'respiratory_rate'
  | 'vo2max'
  | 'wrist_temperature'
  | 'workouts'
  | 'weight'
  | 'body_fat'
  | 'mindful'
  | 'other';

/** Name, unit and whether a day's samples add up (energy, steps) or are read one by one (heart). */
export const HEALTH_KINDS: Record<HealthKind, { label: string; unit: string; sums: boolean; whole?: boolean }> = {
  heart_rate: { label: 'Battito', unit: 'bpm', sums: false },
  active_energy: { label: 'Energia attiva', unit: 'kcal', sums: true },
  resting_energy: { label: 'Energia a riposo', unit: 'kcal', sums: true },
  steps: { label: 'Passi', unit: '', sums: true, whole: true },
  distance: { label: 'Distanza', unit: 'km', sums: true },
  exercise_minutes: { label: 'Minuti di esercizio', unit: 'min', sums: true },
  stand_minutes: { label: 'Minuti in piedi', unit: 'min', sums: true },
  flights: { label: 'Piani saliti', unit: '', sums: true, whole: true },
  sleep: { label: 'Sonno', unit: '', sums: false },
  resting_heart_rate: { label: 'Battito a riposo', unit: 'bpm', sums: false },
  walking_heart_rate: { label: 'Battito camminando', unit: 'bpm', sums: false },
  hrv: { label: 'HRV', unit: 'ms', sums: false },
  oxygen: { label: 'Ossigeno nel sangue', unit: '%', sums: false },
  respiratory_rate: { label: 'Respirazione', unit: 'atti/min', sums: false },
  vo2max: { label: 'VO2 max', unit: '', sums: false },
  wrist_temperature: { label: 'Temperatura del polso', unit: '°C', sums: false },
  workouts: { label: 'Allenamenti', unit: '', sums: false },
  weight: { label: 'Peso', unit: 'kg', sums: false },
  body_fat: { label: 'Massa grassa', unit: '%', sums: false },
  mindful: { label: 'Consapevolezza', unit: 'min', sums: true },
  other: { label: 'Altro', unit: '', sums: false },
};

export function isHealthKind(value: unknown): value is HealthKind {
  return typeof value === 'string' && value in HEALTH_KINDS;
}

export type HealthSample = {
  /** ISO dates, as received (with their offset). */
  start: string;
  end: string;
  /** The number, when there is one. */
  value: number | null;
  /** The value's words: a sleep stage, a workout's name, or the whole value when not a number. */
  text: string | null;
};

const MONTHS: Record<string, number> = {
  gen: 1, feb: 2, mar: 3, apr: 4, mag: 5, giu: 6, lug: 7, ago: 8, set: 9, ott: 10, nov: 11, dic: 12,
  jan: 1, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, dec: 12,
};

/**
 * A date as Shortcuts may write it: ISO 8601 (asked for in the steps), or the Italian medium form
 * ("1 dic 2026, 10:24" / "1 dic 2026 alle 10:24:05") if the format was left as it was.
 */
export function parseHealthDate(text: string): Date | null {
  const t = text.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) {
    const d = new Date(t.replace(' ', 'T'));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const m = /^(\d{1,2})\s+([a-zà-ù]{3})[a-zà-ù.]*\s+(\d{4})(?:,|\s+alle|\s+at)?\s+(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?/i.exec(t);
  if (!m) return null;
  const month = MONTHS[m[2].toLowerCase()];
  if (!month) return null;
  const d = new Date(Number(m[3]), month - 1, Number(m[1]), Number(m[4]), Number(m[5]), Number(m[6] ?? 0));
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * "72", "72 bpm", "1.234,5 kcal", "0.45": the number in front; null if it does not start with one.
 * `whole`: counts such as steps, where "12.345" is twelve thousand (Italian grouping), not twelve.
 */
export function parseHealthNumber(text: string, whole = false): number | null {
  const m = /^\s*(-?[\d.,]+)/.exec(text);
  if (!m) return null;
  let n = m[1];
  if (whole && /^-?\d{1,3}([.,]\d{3})+$/.test(n)) return Number(n.replace(/[.,]/g, ''));
  // "1.234,5" and "1,234.5": the last separator is the decimal one when both are there.
  if (n.includes(',') && n.includes('.')) n = n.lastIndexOf(',') > n.lastIndexOf('.') ? n.replace(/\./g, '').replace(',', '.') : n.replace(/,/g, '');
  else if (n.includes(',')) n = n.replace(',', '.');
  else if ((n.match(/\./g) ?? []).length > 1) n = n.replace(/\./g, '');
  const value = Number(n);
  return Number.isFinite(value) ? value : null;
}

/** The lines Shortcuts sent, read; the ones that cannot be read are counted, not kept. */
export function parseHealthSamples(text: string, whole = false): { samples: HealthSample[]; skipped: number } {
  const samples: HealthSample[] = [];
  let skipped = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '') continue;
    const parts = line.split('|').map((p) => p.trim());
    const start = parts[0] ? parseHealthDate(parts[0]) : null;
    if (!start || parts.length < 2) {
      skipped += 1;
      continue;
    }
    // "start|value" is accepted too: a sample at one moment.
    const end = parts.length >= 3 ? parseHealthDate(parts[1]) : start;
    const valueText = parts.length >= 3 ? parts.slice(2).join('|') : parts[1];
    if (!end) {
      skipped += 1;
      continue;
    }
    const value = parseHealthNumber(valueText, whole);
    const words = valueText.replace(/^\s*-?[\d.,]+\s*/, '').trim();
    samples.push({ start: start.toISOString(), end: end.toISOString(), value, text: words === '' ? null : words });
  }
  return { samples, skipped };
}

export type SleepStage = 'deep' | 'rem' | 'core' | 'awake' | 'inBed' | 'asleep';

/** A sleep sample's words, in Italian or English, as the Health app names its stages. */
export function sleepStage(text: string | null): SleepStage | null {
  const t = (text ?? '').toLowerCase();
  if (/profond|deep/.test(t)) return 'deep';
  if (/\brem\b/.test(t)) return 'rem';
  if (/princip|core|leggero|light/.test(t)) return 'core';
  if (/svegli|awake/.test(t)) return 'awake';
  if (/a letto|in bed|inbed/.test(t)) return 'inBed';
  if (/sonno|dorm|asleep|unspecified/.test(t)) return 'asleep';
  return null;
}

/**
 * One text for many kinds: each line starts with its kind ("heart_rate|start|end|value"), so a
 * single "Send to Fuel" at the end of the shortcut carries everything. Lines without a kind of
 * their own belong to `fallback`.
 */
export function splitByKind(text: string, fallback: HealthKind): Map<HealthKind, string> {
  const out = new Map<HealthKind, string[]>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '') continue;
    const bar = line.indexOf('|');
    const head = bar > 0 ? line.slice(0, bar).trim().toLowerCase() : '';
    const kind = isHealthKind(head) ? head : fallback;
    const rest = isHealthKind(head) ? line.slice(bar + 1) : line;
    out.set(kind, [...(out.get(kind) ?? []), rest]);
  }
  return new Map([...out].map(([k, lines]) => [k, lines.join('\n')]));
}

/**
 * The samples as three lists in the same order, as the fast action sends them: ISO dates and the
 * values as text. A missing end is the start: a sample at one moment.
 */
export function samplesFromLists(starts: unknown[], ends: unknown, values: unknown, whole = false): HealthSample[] {
  const endList = Array.isArray(ends) ? ends : [];
  const valueList = Array.isArray(values) ? values : [];
  const out: HealthSample[] = [];
  starts.forEach((s, i) => {
    const start = typeof s === 'string' ? parseHealthDate(s) : null;
    const e = endList[i];
    const end = typeof e === 'string' ? parseHealthDate(e) : start;
    if (!start || !end) return;
    const v = valueList[i];
    const valueText = typeof v === 'number' ? String(v) : typeof v === 'string' ? v : '';
    const value = parseHealthNumber(valueText, whole);
    const words = valueText.replace(/^\s*-?[\d.,]+\s*/, '').trim();
    out.push({ start: start.toISOString(), end: end.toISOString(), value, text: words === '' ? null : words });
  });
  return out;
}
