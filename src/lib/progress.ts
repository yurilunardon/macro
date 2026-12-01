import { addDays, addMonths, daysBetween, formatMonthName, fromDateKey, monthOf, monthRange, weekOf, type DateKey } from './dates';
import { formatNumber } from './format';
import { averageSetTimes, type SetTimes, type SetTimeTotals } from './training';

export type Period = 'week' | 'month' | 'year';

/** What the numbers need of a finished workout. */
export type ProgressWorkout = { date: DateKey; startedAt: string; endedAt: string; workSets: number; tonnage: number; times?: SetTimeTotals };

export type PeriodRange = {
  from: DateKey;
  to: DateKey;
  previousFrom: DateKey;
  previousTo: DateKey;
  /** "Questa settimana", "Ottobre", "2026". */
  label: string;
  /** "della settimana scorsa", "di settembre", "del 2025". */
  previousOf: string;
  /** "la settimana scorsa", "settembre", "il 2025". */
  previousName: string;
};

/** The week, month or year holding `today`, with the one before it to compare with. */
export function periodRange(period: Period, today: DateKey): PeriodRange {
  if (period === 'week') {
    const week = weekOf(today);
    return {
      from: week[0],
      to: week[6],
      previousFrom: addDays(week[0], -7),
      previousTo: addDays(week[6], -7),
      label: 'Questa settimana',
      previousOf: 'della settimana scorsa',
      previousName: 'la settimana scorsa',
    };
  }
  if (period === 'month') {
    const month = monthOf(today);
    const before = addMonths(month, -1);
    const name = formatMonthName(before).toLowerCase();
    const { from, to } = monthRange(month);
    const previous = monthRange(before);
    return { from, to, previousFrom: previous.from, previousTo: previous.to, label: formatMonthName(month), previousOf: `di ${name}`, previousName: name };
  }
  const year = Number(today.slice(0, 4));
  return {
    from: `${year}-01-01`,
    to: `${year}-12-31`,
    previousFrom: `${year - 1}-01-01`,
    previousTo: `${year - 1}-12-31`,
    label: String(year),
    previousOf: `del ${year - 1}`,
    previousName: `il ${year - 1}`,
  };
}

export function workoutsBetween<W extends ProgressWorkout>(workouts: readonly W[], from: DateKey, to: DateKey): W[] {
  return workouts.filter((w) => w.date >= from && w.date <= to);
}

export function totalsOf(workouts: readonly ProgressWorkout[]): { count: number; seconds: number; sets: number; kg: number } {
  return {
    count: workouts.length,
    seconds: workouts.reduce((sum, w) => sum + (new Date(w.endedAt).getTime() - new Date(w.startedAt).getTime()) / 1000, 0),
    sets: workouts.reduce((sum, w) => sum + w.workSets, 0),
    kg: workouts.reduce((sum, w) => sum + w.tonnage, 0),
  };
}

/** "3 in più di settembre", "1 in meno della settimana scorsa", "Come il 2025"; null with nothing to say. */
export function compareCounts(now: number, before: number, range: Pick<PeriodRange, 'previousOf' | 'previousName'>): { text: string; trend: 'up' | 'down' | 'same' } | null {
  if (now === 0 && before === 0) return null;
  if (now === before) return { text: `Come ${range.previousName}`, trend: 'same' };
  const diff = Math.abs(now - before);
  return now > before ? { text: `${diff} in più ${range.previousOf}`, trend: 'up' } : { text: `${diff} in meno ${range.previousOf}`, trend: 'down' };
}

/** How often so far: for a week the days out of seven, for longer the average per week up to today. */
export function howOften(period: Period, count: number, from: DateKey, to: DateKey, today: DateKey): string {
  if (period === 'week') return `${count} ${count === 1 ? 'giorno' : 'giorni'} su 7`;
  const end = today < to ? today : to;
  const days = daysBetween(from, end) + 1;
  const perWeek = count / Math.max(1, days / 7);
  return `In media ${formatNumber(perWeek, 1)} a settimana`;
}

export type VolumeBucket = { key: string; label: string; title: string; kg: number };
export type PeriodBucket = { key: string; label: string; title: string; value: number };

const WEEKDAY_LETTERS = ['L', 'M', 'M', 'G', 'V', 'S', 'D'];
const WEEKDAY_NAMES = ['Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato', 'Domenica'];
const MONTH_LETTERS = ['G', 'F', 'M', 'A', 'M', 'G', 'L', 'A', 'S', 'O', 'N', 'D'];

/** A value for each stretch of a period, split as it reads best: by day, by week of the month, by month. */
function periodBuckets<W extends ProgressWorkout>(period: Period, workouts: readonly W[], range: Pick<PeriodRange, 'from' | 'to'>, valueOf: (workouts: readonly W[]) => number): PeriodBucket[] {
  const inside = workoutsBetween(workouts, range.from, range.to);
  const value = (from: DateKey, to: DateKey) => valueOf(workoutsBetween(inside, from, to));
  if (period === 'week') {
    return WEEKDAY_LETTERS.map((label, i) => {
      const day = addDays(range.from, i);
      return { key: day, label, title: WEEKDAY_NAMES[i], value: value(day, day) };
    });
  }
  if (period === 'year') {
    const year = range.from.slice(0, 4);
    return MONTH_LETTERS.map((label, i) => {
      const month = `${year}-${String(i + 1).padStart(2, '0')}`;
      const { from, to } = monthRange(month);
      return { key: month, label, title: formatMonthName(month), value: value(from, to) };
    });
  }
  const buckets: PeriodBucket[] = [];
  // The weeks of the month, Monday to Sunday, cut at its first and last day.
  for (let start = range.from, n = 1; start <= range.to; n += 1) {
    const sunday = weekOf(start)[6];
    const end = sunday < range.to ? sunday : range.to;
    buckets.push({ key: start, label: `S${n}`, title: `Settimana ${n}`, value: value(start, end) });
    start = addDays(end, 1);
  }
  return buckets;
}

/** The kilos lifted over a period. */
export function volumeBuckets(period: Period, workouts: readonly ProgressWorkout[], range: Pick<PeriodRange, 'from' | 'to'>): VolumeBucket[] {
  return periodBuckets(period, workouts, range, (inside) => inside.reduce((total, w) => total + w.tonnage, 0)).map(({ value, ...bucket }) => ({ ...bucket, kg: value }));
}

/** The average time between sets over a period; 0 where it is not known. */
export function restBuckets(period: Period, workouts: readonly ProgressWorkout[], range: Pick<PeriodRange, 'from' | 'to'>): PeriodBucket[] {
  return periodBuckets(period, workouts, range, (inside) => timesOf(inside).between ?? 0);
}

/** How the time of a period's workouts went, on average. */
export function timesOf(workouts: readonly ProgressWorkout[]): SetTimes & { workout: number | null } {
  return {
    ...averageSetTimes(workouts.flatMap((w) => (w.times ? [w.times] : []))),
    workout: workouts.length > 0 ? totalsOf(workouts).seconds / workouts.length : null,
  };
}

/** "45 s", "2 min 05": a difference between two times. */
function formatSpan(seconds: number): string {
  const s = Math.round(seconds);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min${s % 60 === 0 ? '' : ` ${String(s % 60).padStart(2, '0')}`}`;
}

/** "12 s in meno di settembre", "Come la settimana scorsa"; null without both to compare. */
export function compareTimes(now: number | null, before: number | null, range: Pick<PeriodRange, 'previousOf' | 'previousName'>): string | null {
  if (now === null || before === null) return null;
  const diff = Math.round(now - before);
  if (diff === 0) return `Come ${range.previousName}`;
  return `${formatSpan(Math.abs(diff))} in ${diff > 0 ? 'più' : 'meno'} ${range.previousOf}`;
}

/** How many workouts in each month of the year of `from`, January first. */
export function workoutsPerMonth(workouts: readonly ProgressWorkout[], from: DateKey): { key: string; title: string; count: number }[] {
  const year = from.slice(0, 4);
  return Array.from({ length: 12 }, (_, i) => {
    const key = `${year}-${String(i + 1).padStart(2, '0')}`;
    return { key, title: formatMonthName(key), count: workouts.filter((w) => w.date.startsWith(key)).length };
  });
}

/** The month as weeks of seven days, Monday first; null for the days of the months around it. */
export function monthWeeks(month: string): (DateKey | null)[][] {
  const { from, to } = monthRange(month);
  const weeks: (DateKey | null)[][] = [];
  for (let monday = weekOf(from)[0]; monday <= to; monday = addDays(monday, 7)) {
    weeks.push(weekOf(monday).map((day) => (day >= from && day <= to ? day : null)));
  }
  return weeks;
}

/** The day of the month, as the grid shows it. */
export function dayNumber(day: DateKey): string {
  return String(fromDateKey(day).getDate());
}

/** The work sets of each day with a workout, for the squares of the regularity. */
export function setsByDay(workouts: readonly ProgressWorkout[]): Map<DateKey, number> {
  const days = new Map<DateKey, number>();
  for (const w of workouts) days.set(w.date, (days.get(w.date) ?? 0) + Math.max(1, w.workSets));
  return days;
}

/**
 * How green a day's square is, as on GitHub: 0 with no workout, then 1 to 4 by its work sets, on a
 * fixed scale so a colour means the same in every month: a short session pale, a long one bright.
 */
export const HEAT_STEPS = [8, 14, 20] as const;

export function heatLevel(sets: number): 0 | 1 | 2 | 3 | 4 {
  if (sets <= 0) return 0;
  const step = HEAT_STEPS.findIndex((limit) => sets < limit);
  return (step === -1 ? 4 : step + 1) as 1 | 2 | 3 | 4;
}

/**
 * The weeks of a year as GitHub draws them: one column a week, Monday on top, the days outside the
 * year empty. With each column, the month that starts in it, to name it above.
 */
const MONTH_SHORT = ['Gen', 'Feb', 'Mar', 'Apr', 'Mag', 'Giu', 'Lug', 'Ago', 'Set', 'Ott', 'Nov', 'Dic'];

export function yearWeeks(year: number): { days: (DateKey | null)[]; month: string | null }[] {
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  const columns: { days: (DateKey | null)[]; month: string | null }[] = [];
  for (let monday = weekOf(from)[0]; monday <= to; monday = addDays(monday, 7)) {
    const days = weekOf(monday).map((day) => (day >= from && day <= to ? day : null));
    const first = days.find((day) => day !== null && day.endsWith('-01')) ?? (columns.length === 0 ? from : null);
    columns.push({ days, month: first ? MONTH_SHORT[Number(first.slice(5, 7)) - 1] : null });
  }
  return columns;
}
