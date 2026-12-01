/**
 * How the weight on an exercise goes up (round 23, board 5, option C): per session the heaviest
 * weight of its work sets, as steps over time, every step up counted with how much and how often.
 */
import { daysBetween, type DateKey } from './dates';
import { isWorkSet, type LoggedSet } from './training';

export type LoadPoint = { date: DateKey; kg: number };

export type LoadSummary = {
  points: LoadPoint[];
  first: number;
  current: number;
  /** Current less first: what the weight gained over the points. */
  gain: number;
  /** Sessions heavier than the one before. */
  increases: number;
  /** On average, days from one step up to the next (from the first session); null without one. */
  everyDays: number | null;
  /** The usual step up, the middle one of them; null without any. */
  step: number | null;
  /** Days since the last step up (or since the first session, without any). */
  stalledDays: number;
};

/** The heaviest work-set weight of each session, oldest first; sessions without weights left out. */
export function loadPoints(sessions: readonly { date: DateKey; startedAt?: string; sets: readonly LoggedSet[] }[]): LoadPoint[] {
  return [...sessions]
    .sort((a, b) => (a.startedAt ?? a.date).localeCompare(b.startedAt ?? b.date))
    .flatMap((s) => {
      const kg = Math.max(0, ...s.sets.filter(isWorkSet).map((set) => set.weight ?? 0));
      return kg > 0 ? [{ date: s.date, kg }] : [];
    });
}

export function loadSummary(points: readonly LoadPoint[], today: DateKey): LoadSummary | null {
  if (points.length === 0) return null;
  const ups: { date: DateKey; by: number }[] = [];
  for (let i = 1; i < points.length; i++) {
    if (points[i].kg > points[i - 1].kg) ups.push({ date: points[i].date, by: points[i].kg - points[i - 1].kg });
  }
  const steps = ups.map((u) => u.by).sort((a, b) => a - b);
  const last = ups.length > 0 ? ups[ups.length - 1].date : points[0].date;
  return {
    points: [...points],
    first: points[0].kg,
    current: points[points.length - 1].kg,
    gain: points[points.length - 1].kg - points[0].kg,
    increases: ups.length,
    everyDays: ups.length > 0 ? Math.round(daysBetween(points[0].date, last) / ups.length) : null,
    step: steps.length > 0 ? steps[Math.floor((steps.length - 1) / 2)] : null,
    stalledDays: daysBetween(last, today),
  };
}

/** "un salto ogni 10 giorni", "fermo da 4 settimane", for a line under the exercise's name. */
export function loadPace(summary: LoadSummary): string {
  if (summary.increases > 0 && summary.stalledDays < 28) {
    return summary.everyDays !== null && summary.everyDays > 0 ? `un salto ogni ${summary.everyDays} giorni` : `${summary.increases} salti`;
  }
  const weeks = Math.floor(summary.stalledDays / 7);
  return weeks >= 1 ? `fermo da ${weeks === 1 ? '1 settimana' : `${weeks} settimane`}` : 'appena iniziato';
}
