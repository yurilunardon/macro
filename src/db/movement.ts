import type { SQLiteDatabase } from 'expo-sqlite';

import { buildAgenda, expandActivities } from '@/lib/calendar';
import { addDays, daysFrom, toDateKey, type DateKey } from '@/lib/dates';
import { computeMovement, usualActive, type Movement, type WatchWorkout } from '@/lib/movement';

import { getCalendar } from './calendar';

/**
 * What moving added to each of these days (lib/movement): the calendar's activities and workouts,
 * the Watch's workouts and the day's active calories, all read once for the whole span.
 */
export async function getMovements(db: SQLiteDatabase, dates: readonly DateKey[], today: DateKey, now = new Date()): Promise<Map<DateKey, Movement>> {
  const out = new Map<DateKey, Movement>();
  if (dates.length === 0) return out;
  const sorted = [...dates].sort();
  const from = sorted[0];
  const to = sorted[sorted.length - 1];
  const early = addDays(from, -15);

  const [calendar, watchRows, energyRows] = await Promise.all([
    getCalendar(db, from, to),
    db.getAllAsync<{ start: string; end: string; value: number | null; text: string }>(
      `SELECT start, end, value, text FROM health_samples WHERE kind = 'workouts' AND start >= ? AND start < ?`,
      new Date(`${early}T00:00:00`).toISOString(),
      new Date(`${addDays(to, 1)}T00:00:00`).toISOString(),
    ),
    db.getAllAsync<{ start: string; end: string; value: number }>(
      `SELECT start, end, value FROM health_samples WHERE kind = 'active_energy' AND value IS NOT NULL AND start >= ? AND start < ?`,
      new Date(`${early}T00:00:00`).toISOString(),
      new Date(`${addDays(to, 1)}T00:00:00`).toISOString(),
    ),
  ]);

  const watchByDay = new Map<DateKey, WatchWorkout[]>();
  for (const r of watchRows) {
    const day = toDateKey(new Date(r.start));
    watchByDay.set(day, [...(watchByDay.get(day) ?? []), { start: r.start, end: r.end, kcal: r.value, type: r.text || null }]);
  }
  const windows = watchRows.map((r) => [Date.parse(r.start), Date.parse(r.end)] as const);
  // The active calories of each day outside the Watch's workouts: what an ordinary day moves.
  const activeByDay = new Map<DateKey, number>();
  for (const e of energyRows) {
    const t = Date.parse(e.start);
    if (windows.some(([a, b]) => t >= a && t <= b)) continue;
    const day = toDateKey(new Date(t));
    activeByDay.set(day, (activeByDay.get(day) ?? 0) + e.value);
  }
  const span = daysFrom(early, to);

  const agenda = buildAgenda({
    occurrences: expandActivities(calendar.plans, calendar.records, from, to),
    workouts: calendar.workouts,
    gymTypeId: calendar.gymTypeId,
    today,
    rotation: calendar.rotation,
    kinds: calendar.kinds,
  });
  const types = new Map(calendar.types.map((t) => [t.id, t]));

  for (const date of sorted) {
    out.set(
      date,
      computeMovement({
        agenda: agenda.get(date) ?? [],
        types,
        gymTypeId: calendar.gymTypeId,
        watch: watchByDay.get(date) ?? [],
        activeOutside: activeByDay.get(date) ?? null,
        usual: usualActive(activeByDay, date, span),
        now,
      }),
    );
  }
  return out;
}
