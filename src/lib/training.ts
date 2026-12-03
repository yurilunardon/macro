import type { ExerciseKind, Muscle } from './exercises';
import { formatNumber } from './format';

export type SetType = 'normal' | 'warmup' | 'drop' | 'failure';

export const SET_TYPES: readonly { key: SetType; label: string; short: string }[] = [
  { key: 'normal', label: 'Serie normale', short: '' },
  { key: 'warmup', label: 'Riscaldamento', short: 'R' },
  { key: 'drop', label: 'Drop set', short: 'D' },
  { key: 'failure', label: 'A cedimento', short: 'C' },
];

export function isSetType(value: unknown): value is SetType {
  return SET_TYPES.some((t) => t.key === value);
}

export type LoggedSet = {
  type: SetType;
  /** kg; for bodyweight exercises the added weight, if any. */
  weight: number | null;
  reps: number | null;
  /** For holds such as the plank. */
  seconds: number | null;
  /** Reps in reserve: how many more were possible. */
  rir: number | null;
  done: boolean;
};

/** Sets that count for progress and volume: completed, and not warm-ups. */
export function isWorkSet(set: LoggedSet): boolean {
  return set.done && set.type !== 'warmup';
}

/**
 * Estimated one-rep max (Epley). Beyond 12 reps the estimate stops being meaningful, so those
 * sets have none.
 */
export function estimateOneRepMax(weight: number | null, reps: number | null): number | null {
  if (weight === null || reps === null || weight <= 0 || reps <= 0 || reps > 12) return null;
  if (reps === 1) return weight;
  return weight * (1 + reps / 30);
}

export type Plan = { sets: number; repMin: number; repMax: number };

export type Suggestion =
  | { kind: 'first' }
  | { kind: 'increase'; weight: number; reps: number }
  | { kind: 'repeat'; weight: number | null; reps: number }
  | { kind: 'hold'; seconds: number };

function roundTo(value: number, step: number): number {
  return Math.round(value / step) * step;
}

/**
 * Double progression: stay on a weight and add reps until every work set reaches the top of
 * the range, then add the smallest load jump and start again from the bottom of the range.
 * `last` is the previous session of this exercise.
 */
export function suggestNext(plan: Plan, last: readonly LoggedSet[], increment: number, kind: ExerciseKind): Suggestion {
  const work = last.filter((s) => s.done && (s.type === 'normal' || s.type === 'failure'));
  if (kind === 'time') {
    const best = Math.max(0, ...work.map((s) => s.seconds ?? 0));
    return best > 0 ? { kind: 'hold', seconds: best + 5 } : { kind: 'first' };
  }
  const withReps = work.filter((s) => s.reps !== null && s.reps > 0);
  if (withReps.length === 0) return { kind: 'first' };

  const top = Math.max(...withReps.map((s) => s.weight ?? 0));
  const atTop = withReps.filter((s) => (s.weight ?? 0) === top);
  const minReps = Math.min(...atTop.map((s) => s.reps ?? 0));
  const enoughSets = atTop.length >= Math.min(plan.sets, withReps.length);

  if (kind === 'weight' && top > 0 && enoughSets && minReps >= plan.repMax) {
    return { kind: 'increase', weight: roundTo(top + increment, 0.25), reps: plan.repMin };
  }
  const reps = Math.min(plan.repMax, Math.max(plan.repMin, minReps + 1));
  return { kind: 'repeat', weight: top > 0 ? top : null, reps };
}

export type Progression = {
  direction: 'up' | 'down';
  /** Reps (or seconds) of each work set last time, in order. */
  counts: number[];
  /** The load to use now, for exercises with a weight; null when only the reps can change. */
  weight: number | null;
};

/**
 * What the last session says about the load, against the planned range: every work set at the
 * top of the range or past it means the weight has become light; half or more of them under
 * the bottom means it was too heavy. Null when it was about right or there is nothing to go by.
 */
export function progression(
  last: readonly LoggedSet[],
  range: { min: number; max: number } | null,
  kind: ExerciseKind,
  increment: number,
): Progression | null {
  if (!range) return null;
  const work = last.filter((s) => s.done && (s.type === 'normal' || s.type === 'failure'));
  const counts = work.map((s) => (kind === 'time' ? s.seconds : s.reps)).filter((n): n is number => n !== null && n > 0);
  if (counts.length === 0) return null;
  const top = Math.max(0, ...work.map((s) => s.weight ?? 0));
  const loaded = kind === 'weight' && top > 0;
  if (counts.every((n) => n >= range.max)) {
    return { direction: 'up', counts, weight: loaded ? roundTo(top + increment, 0.25) : null };
  }
  if (counts.filter((n) => n < range.min).length * 2 >= counts.length) {
    return { direction: 'down', counts, weight: loaded && top > increment ? roundTo(top - increment, 0.25) : null };
  }
  return null;
}

/** "80 kg × 8", "+10 kg × 6" for added weight, "× 12" with the body only, "45 s". */
export function formatSet(set: Pick<LoggedSet, 'weight' | 'reps' | 'seconds'>, kind: ExerciseKind): string {
  if (kind === 'time') return set.seconds !== null ? `${formatNumber(set.seconds, 0)} s` : '—';
  const reps = set.reps !== null ? `× ${set.reps}` : '';
  if (set.weight === null || set.weight === 0) return kind === 'bodyweight' ? reps || '—' : reps ? `— ${reps}` : '—';
  const weight = `${kind === 'bodyweight' ? '+' : ''}${formatNumber(set.weight, 2)} kg`;
  return reps ? `${weight} ${reps}` : weight;
}

/** A set in little room, for a line with all of an exercise's sets: "90×6", "×12", "45 s". */
export function formatSetShort(set: Pick<LoggedSet, 'weight' | 'reps' | 'seconds'>, kind: ExerciseKind): string {
  if (kind === 'time') return set.seconds !== null ? `${formatNumber(set.seconds, 0)} s` : '—';
  const reps = set.reps !== null ? `×${set.reps}` : '';
  return set.weight === null || set.weight === 0 ? reps || '—' : `${formatNumber(set.weight, 2)}${reps}`;
}

type SetValues = Pick<LoggedSet, 'type' | 'weight' | 'reps' | 'seconds'>;

function weightOf(set: SetValues, kind: ExerciseKind): number | null {
  if (kind === 'time' || set.weight === null || (set.weight === 0 && kind === 'bodyweight')) return null;
  return set.weight;
}

function timeText(seconds: number): string {
  return seconds >= 60 ? formatDuration(seconds) : `${formatNumber(seconds, 0)} s`;
}

/** "80", or "75–80" from the lowest to the highest. */
function spread(values: readonly number[], decimals: number): string | null {
  if (values.length === 0) return null;
  const low = Math.min(...values);
  const high = Math.max(...values);
  return low === high ? formatNumber(low, decimals) : `${formatNumber(low, decimals)}–${formatNumber(high, decimals)}`;
}

/** An exercise's work sets on one line: "3 serie · 75–80 kg · 6–8 rip". */
export type SetSummary = { count: number; weight: string | null; reps: string | null; time: string | null };

/**
 * The quick look at an exercise done, for a row of the training line: how many sets, and the
 * load and reps from the lowest to the highest, each with its unit.
 */
export function summarizeSets(sets: readonly SetValues[], kind: ExerciseKind): SetSummary {
  const loads = sets.map((set) => weightOf(set, kind)).filter((w): w is number => w !== null);
  const weight = spread(loads, 2);
  const reps = kind === 'time' ? null : spread(sets.map((set) => set.reps).filter((r): r is number => r !== null), 0);
  const seconds = kind === 'time' ? sets.map((set) => set.seconds).filter((t): t is number => t !== null) : [];
  const time = seconds.length === 0 ? null : Math.min(...seconds) === Math.max(...seconds) ? timeText(seconds[0]) : `${timeText(Math.min(...seconds))}–${timeText(Math.max(...seconds))}`;
  return {
    count: sets.length,
    weight: weight === null ? null : `${kind === 'bodyweight' ? '+' : ''}${weight} kg`,
    reps: reps === null ? null : `${reps} rip`,
    time,
  };
}

/** One set of a workout done, as a row of its table. */
export type SetRowText = {
  /** "1", "2"… as in the workout; "R" a warm-up set, "D" a drop set, "C" one to failure. */
  badge: string;
  warmUp: boolean;
  /** "80 kg", "+10 kg"; null without a load. */
  weight: string | null;
  /** The same without the unit, for a column that has it in its heading: "80", "+10". */
  load: string | null;
  reps: string | null;
  /** The reps alone: "9". */
  count: string | null;
  time: string | null;
  /** Reps (or seconds) outside the range planned, for a normal set or one to failure. */
  outside: 'above' | 'below' | null;
  /** The reps (or seconds) as a number, when the set is one held to the range planned. */
  ranged: number | null;
};

/** Each set of an exercise done, numbered as in the workout, with what was off the plan. */
export function setRows(sets: readonly SetValues[], kind: ExerciseKind, range: { min: number; max: number } | null): SetRowText[] {
  let ordinal = 0;
  return sets.map((set) => {
    const badge = set.type === 'warmup' ? 'R' : set.type === 'drop' ? 'D' : set.type === 'failure' ? 'C' : String(++ordinal);
    const load = weightOf(set, kind);
    const counted = kind === 'time' ? set.seconds : set.reps;
    const checked = range !== null && counted !== null && (set.type === 'normal' || set.type === 'failure');
    return {
      badge,
      warmUp: set.type === 'warmup',
      weight: load === null ? null : `${kind === 'bodyweight' ? '+' : ''}${formatNumber(load, 2)} kg`,
      load: load === null ? null : `${kind === 'bodyweight' ? '+' : ''}${formatNumber(load, 2)}`,
      reps: kind === 'time' || set.reps === null ? null : `${set.reps} rip`,
      count: kind === 'time' || set.reps === null ? null : String(set.reps),
      time: kind === 'time' && set.seconds !== null ? timeText(set.seconds) : null,
      outside: checked && counted > range.max ? 'above' : checked && counted < range.min ? 'below' : null,
      ranged: checked ? counted : null,
    };
  });
}

/** "6,1 t" or "850 kg". */
export function formatLifted(kg: number): string {
  return kg >= 1000 ? `${formatNumber(kg / 1000, 1)} t` : `${Math.round(kg)} kg`;
}

/** "1:30" for a rest; "32:10" or "1:02:05" for a workout that is running. */
export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(s / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  const seconds = String(s % 60).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`;
}

/** "45 s", "1 min 30 s", "2 min": a few seconds or minutes said with their units. */
export function formatSeconds(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  if (s < 60) return `${s} s`;
  const minutes = Math.floor(s / 60);
  const seconds = s % 60;
  return seconds === 0 ? `${minutes} min` : `${minutes} min ${seconds} s`;
}

/** "1 h 05 min", "48 min": for finished workouts. */
export function formatWorkoutLength(totalSeconds: number): string {
  const minutes = Math.max(1, Math.round(totalSeconds / 60));
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
}

/** "41 min" or "1 h 02", for a number in a narrow column. */
export function formatWorkoutLengthShort(totalSeconds: number): string {
  const minutes = Math.max(1, Math.round(totalSeconds / 60));
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`;
}

export type ExerciseChange = {
  trend: 'up' | 'down' | 'same' | 'new';
  /** "+5 kg", "+3 rip", "=", "Nuovo". */
  label: string;
  /** The best set last time, when it differs: "65×8". */
  was: string | null;
};

/** The set that counts: the heaviest, the one with most reps at that load, or the longest. */
function topSet<T extends Pick<LoggedSet, 'weight' | 'reps' | 'seconds'>>(sets: readonly T[]): T | null {
  return sets.reduce<T | null>((best, set) => {
    if (best === null) return set;
    const load = (set.weight ?? 0) - (best.weight ?? 0);
    if (load !== 0) return load > 0 ? set : best;
    return (set.reps ?? 0) + (set.seconds ?? 0) > (best.reps ?? 0) + (best.seconds ?? 0) ? set : best;
  }, null);
}

/** How an exercise compares with last time: more load first, then more reps or seconds at the same load. */
export function exerciseChange(sets: readonly LoggedSet[], previous: readonly LoggedSet[], kind: ExerciseKind): ExerciseChange {
  const now = topSet(sets);
  const before = topSet(previous.filter((set) => set.done && set.type !== 'warmup'));
  if (!now || !before) return { trend: 'new', label: 'Nuovo', was: null };
  const was = formatSetShort(before, kind);
  const signed = (value: number) => `${value > 0 ? '+' : '−'}${formatNumber(Math.abs(value), 2)}`;
  const load = (now.weight ?? 0) - (before.weight ?? 0);
  if (kind !== 'time' && load !== 0) return { trend: load > 0 ? 'up' : 'down', label: `${signed(load)} kg`, was };
  const count = kind === 'time' ? (now.seconds ?? 0) - (before.seconds ?? 0) : (now.reps ?? 0) - (before.reps ?? 0);
  if (count === 0) return { trend: 'same', label: '=', was: null };
  return { trend: count > 0 ? 'up' : 'down', label: `${signed(count)} ${kind === 'time' ? 's' : 'rip'}`, was };
}

/**
 * One set against the same set of last time (round 27 C): heavier is better, then more reps (or
 * seconds) at the same weight. Null when there is nothing to compare.
 */
export function setTrend(
  now: Pick<LoggedSet, 'weight' | 'reps' | 'seconds'>,
  before: Pick<LoggedSet, 'weight' | 'reps' | 'seconds'> | undefined,
  kind: ExerciseKind,
): 'up' | 'same' | 'down' | null {
  if (!before) return null;
  const sign = (value: number) => (value > 0 ? 'up' : value < 0 ? 'down' : 'same');
  if (kind === 'time') return now.seconds === null || before.seconds === null ? null : sign(now.seconds - before.seconds);
  const load = (now.weight ?? 0) - (before.weight ?? 0);
  if (load !== 0) return sign(load);
  return now.reps === null || before.reps === null ? null : sign(now.reps - before.reps);
}

/** What a workout's numbers were, to compare it with another. */
export type WorkoutNumbers = { seconds: number; sets: number; lifted: number };

export type WorkoutComparison = { duration: string; sets: string; lifted: string; liftedTrend: 'up' | 'down' | 'same' };

/** Each number of a workout against last time's, in words: "5 min in meno", "come l’ultima volta". */
export function compareWorkouts(now: WorkoutNumbers, before: WorkoutNumbers): WorkoutComparison {
  const same = 'come l’ultima volta';
  const words = (difference: number, write: (amount: number) => string) =>
    difference === 0 ? same : `${write(Math.abs(difference))} in ${difference > 0 ? 'più' : 'meno'}`;
  const lifted = Math.round(now.lifted - before.lifted);
  return {
    duration: words(Math.round((now.seconds - before.seconds) / 60), (minutes) => `${minutes} min`),
    sets: words(now.sets - before.sets, String),
    lifted: words(lifted, formatLifted),
    liftedTrend: lifted > 0 ? 'up' : lifted < 0 ? 'down' : 'same',
  };
}

/** Longer than this between two sets is a pause, not a rest; a set longer than this was not timed well. */
const LONGEST_REST_S = 15 * 60;
const LONGEST_SET_S = 10 * 60;

export type SetTimes = {
  /** Seconds on average from one set ticked to the next, null with fewer than two. */
  between: number | null;
  /** Seconds a set took on average, from the end of the rest before it to its tick; null if never known. */
  work: number | null;
};

/** The same as sums, so that workouts can be added up into a week or a year, each set counting the same. */
export type SetTimeTotals = { betweenSeconds: number; betweens: number; workSeconds: number; works: number };

/** How the time of a workout went: from when each set was ticked, and when the rest before it ended. */
export function setTimeTotals(all: readonly { doneAt: string | null; startedAt: string | null; type?: SetType }[]): SetTimeTotals {
  const seconds = (from: string, to: string) => (new Date(to).getTime() - new Date(from).getTime()) / 1000;
  // Warming up is not resting: what counts starts after it.
  const sets = all.filter((set) => set.type !== 'warmup');
  const ticks = sets.flatMap((set) => (set.doneAt ? [set.doneAt] : [])).sort();
  const gaps = ticks.slice(1).map((tick, index) => seconds(ticks[index], tick)).filter((gap) => gap > 0 && gap <= LONGEST_REST_S);
  const works = sets
    .flatMap((set) => (set.doneAt && set.startedAt ? [seconds(set.startedAt, set.doneAt)] : []))
    .filter((work) => work > 0 && work <= LONGEST_SET_S);
  const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
  return { betweenSeconds: sum(gaps), betweens: gaps.length, workSeconds: sum(works), works: works.length };
}

/** The averages of one or many workouts. */
export function averageSetTimes(totals: readonly SetTimeTotals[]): SetTimes {
  const add = (pick: (t: SetTimeTotals) => number) => totals.reduce((sum, t) => sum + pick(t), 0);
  const betweens = add((t) => t.betweens);
  const works = add((t) => t.works);
  return { between: betweens > 0 ? add((t) => t.betweenSeconds) / betweens : null, work: works > 0 ? add((t) => t.workSeconds) / works : null };
}

export function setTimes(sets: readonly { doneAt: string | null; startedAt: string | null; type?: SetType }[]): SetTimes {
  return averageSetTimes([setTimeTotals(sets)]);
}

/** Whether nothing is left to do in a workout, leaving out the sets `hidden` says are being deleted. */
export function allSetsDone(exercises: readonly { sets: readonly { id: number; done: boolean }[] }[], hidden: (setId: number) => boolean = () => false): boolean {
  const sets = exercises.flatMap((e) => e.sets).filter((set) => !hidden(set.id));
  return sets.length > 0 && sets.every((set) => set.done);
}

/** Sum of kg × reps over the work sets: the usual "volume" of a session. */
export function tonnage(sets: readonly LoggedSet[]): number {
  return sets.filter(isWorkSet).reduce((sum, s) => sum + (s.weight ?? 0) * (s.reps ?? 0), 0);
}

/**
 * Hard sets per muscle: a set counts fully for the main muscle and half for each secondary one,
 * as commonly done when counting weekly volume.
 */
export function setsPerMuscle(
  sets: readonly { muscle: Muscle; secondary: readonly Muscle[]; count: number }[],
): Map<Muscle, number> {
  const totals = new Map<Muscle, number>();
  for (const { muscle, secondary, count } of sets) {
    totals.set(muscle, (totals.get(muscle) ?? 0) + count);
    for (const m of secondary) totals.set(m, (totals.get(m) ?? 0) + count / 2);
  }
  return totals;
}

export type WorkoutProgress = {
  done: number;
  total: number;
  /** Kg × reps of the work sets ticked so far. */
  volume: number;
  exercisesDone: number;
  /**
   * The set to do now: the first one not ticked after the last one ticked, so skipping ahead to
   * another exercise moves it along; then any left behind.
   */
  current: { exercise: number; set: number } | null;
};

/** Where a workout is at, from its exercises in order. */
export function workoutProgress(
  exercises: readonly { sets: readonly (LoggedSet & { doneAt?: string | null })[] }[],
): WorkoutProgress {
  let done = 0;
  let total = 0;
  let exercisesDone = 0;
  const ticked: LoggedSet[] = [];
  const flat: { exercise: number; set: number; done: boolean; doneAt: string }[] = [];
  for (const [e, ex] of exercises.entries()) {
    total += ex.sets.length;
    for (const [i, set] of ex.sets.entries()) {
      if (set.done) {
        done += 1;
        ticked.push(set);
      }
      flat.push({ exercise: e, set: i, done: set.done, doneAt: set.doneAt ?? '' });
    }
    if (ex.sets.length > 0 && ex.sets.every((set) => set.done)) exercisesDone += 1;
  }
  let last = -1;
  flat.forEach((s, i) => {
    if (s.done && (last < 0 || s.doneAt > flat[last].doneAt)) last = i;
  });
  const next = flat.find((s, i) => i > last && !s.done) ?? flat.find((s) => !s.done);
  return { done, total, volume: tonnage(ticked), exercisesDone, current: next ? { exercise: next.exercise, set: next.set } : null };
}

/** Weekly hard sets per muscle that research links with growth, roughly. */
export const WEEKLY_SETS = { low: 10, high: 20 } as const;

/** How much a set of an exercise counts for a muscle: 1 as its main one, ½ as a secondary one. */
export function muscleShare(exercise: { muscle: Muscle; secondary: readonly Muscle[] }, muscle: Muscle): number {
  if (exercise.muscle === muscle) return 1;
  return exercise.secondary.includes(muscle) ? 0.5 : 0;
}

/** In a rotation of days (Push, Pull, Legs…), the one after the last done, or the first. */
export function nextInRotation<T>(days: readonly T[], lastDone: T | null): T | null {
  if (days.length === 0) return null;
  const index = lastDone === null ? -1 : days.indexOf(lastDone);
  return days[(index + 1) % days.length];
}

/** Best estimated 1RM among some sets, or null. */
export function bestOneRepMax(sets: readonly LoggedSet[]): number | null {
  let best: number | null = null;
  for (const s of sets) {
    if (!isWorkSet(s)) continue;
    const e1rm = estimateOneRepMax(s.weight, s.reps);
    if (e1rm !== null && (best === null || e1rm > best)) best = e1rm;
  }
  return best;
}

/**
 * The symbols a training day can have, with what each says and its colour, in the order they are
 * offered. The colour goes with the symbol wherever the day shows: program, day, history.
 */
export const DAY_ICON_CHOICES = [
  { icon: 'figure.strengthtraining.traditional', label: 'Spinta', color: 'orange' },
  { icon: 'figure.rower', label: 'Tirata', color: 'blue' },
  { icon: 'figure.step.training', label: 'Gambe', color: 'purple' },
  { icon: 'figure.arms.open', label: 'Parte alta', color: 'teal' },
  { icon: 'figure.stairs', label: 'Parte bassa', color: 'indigo' },
  { icon: 'figure.cross.training', label: 'Total body', color: 'green' },
  { icon: 'dumbbell.fill', label: 'Braccia', color: 'red' },
  { icon: 'figure.core.training', label: 'Core', color: 'yellow' },
  { icon: 'figure.strengthtraining.functional', label: 'Funzionale', color: 'pink' },
  { icon: 'figure.highintensity.intervaltraining', label: 'HIIT', color: 'red' },
  { icon: 'figure.run', label: 'Corsa', color: 'green' },
  { icon: 'figure.flexibility', label: 'Mobilità', color: 'teal' },
] as const;

/** The colour of a day's symbol: one of the calendar's system colours. */
export function dayColor(icon: DayIcon): (typeof DAY_ICON_CHOICES)[number]['color'] {
  return DAY_ICON_CHOICES.find((c) => c.icon === icon)?.color ?? 'green';
}

/** SF Symbol for a training day. */
export type DayIcon = (typeof DAY_ICON_CHOICES)[number]['icon'];

function isDayIcon(value: string): value is DayIcon {
  return DAY_ICON_CHOICES.some((c) => c.icon === value);
}

const DAY_ICONS: readonly { words: readonly string[]; icon: DayIcon }[] = [
  // Pressing: chest, shoulders, triceps.
  { words: ['push', 'spinta', 'petto', 'chest'], icon: 'figure.strengthtraining.traditional' },
  // Pulling: back and biceps, a row.
  { words: ['pull', 'tirata', 'trazione', 'dorso', 'schiena', 'back'], icon: 'figure.rower' },
  { words: ['upper', 'superior', 'sopra', 'busto'], icon: 'figure.arms.open' },
  { words: ['lower', 'inferior', 'sotto'], icon: 'figure.stairs' },
  { words: ['leg', 'gamb', 'squat', 'quad', 'glute'], icon: 'figure.step.training' },
  { words: ['full', 'total', 'completo', 'tutto'], icon: 'figure.cross.training' },
  { words: ['braccia', 'arm', 'bicip', 'tricip'], icon: 'dumbbell.fill' },
  { words: ['core', 'addom', 'abs'], icon: 'figure.core.training' },
];

/** The symbol picked for a day, or else the one its name suggests. */
export function dayIcon(name: string, picked?: string | null): DayIcon {
  if (picked && isDayIcon(picked)) return picked;
  const lower = name.toLowerCase();
  return DAY_ICONS.find((d) => d.words.some((w) => lower.includes(w)))?.icon ?? 'figure.strengthtraining.functional';
}
