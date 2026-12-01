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

export type MovementItem = { label: string; kcal: number; estimated: boolean };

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
    const share = w.type && STRENGTH.test(w.type) ? STRENGTH_SHARE : WATCH_SHARE;
    items.push({ label: watchWorkoutName(w.type), kcal: Math.round(w.kcal * share), estimated: false });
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
      if (kcal > 0) items.push({ label: item.workout.name, kcal, estimated: true });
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
    items.push({ label: o.title ?? type?.name ?? 'Attività', kcal: Math.round((rate * minutes) / 60), estimated: true });
  }

  if (input.activeOutside !== null && input.usual !== null) {
    const past = input.activeOutside - input.usual - EXTRA_MARGIN;
    if (past > 0) items.push({ label: 'Più movimento del solito', kcal: Math.round(past * WATCH_SHARE), estimated: false });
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
