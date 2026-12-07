import type { SQLiteDatabase } from 'expo-sqlite';

import { addDays, type DateKey } from '@/lib/dates';

/** The workouts done before the app was used for real: four a week, from Monday 26 October 2026. */
const FIRST_MONDAY: DateKey = '2026-10-26';
const WEEKS = 6;
/** Days after the Monday, the name, and the hour it began (as in the plan of those weeks). */
const WEEK: readonly { after: number; name: string; hour: number }[] = [
  { after: 0, name: 'Braccia e spalle', hour: 21 },
  { after: 2, name: 'Petto', hour: 21 },
  { after: 4, name: 'Schiena', hour: 21 },
  { after: 6, name: 'Gambe', hour: 17 },
];
/** Skipped: the first two missed workouts, Friday 4 and Sunday 6 December. */
const SKIPPED: ReadonlySet<DateKey> = new Set(['2026-12-04', '2026-12-06']);
const MINUTES = 90;

export type PastWorkout = { date: DateKey; name: string; hour: number };

/** The 22 workouts to keep as done, oldest first. */
export function pastWorkouts(): PastWorkout[] {
  const out: PastWorkout[] = [];
  for (let week = 0; week < WEEKS; week++) {
    for (const day of WEEK) {
      const date = addDays(FIRST_MONDAY, week * 7 + day.after);
      if (!SKIPPED.has(date)) out.push({ date, name: day.name, hour: day.hour });
    }
  }
  return out;
}

/** Every table, children before parents, so no foreign key points at a missing row. */
const TABLES = [
  'supplement_doses', 'supplement_day', 'supplement_purchases', 'supplement_packages', 'supplements',
  'activities', 'activity_plans', 'activity_types',
  'saved_meal_items', 'saved_meals',
  'recipe_ingredients', 'recipes',
  'entries', 'foods',
  'weights', 'day_types', 'measurements', 'health_samples',
  'workout_sets', 'workout_exercises', 'workouts',
  'day_exercises', 'program_days', 'programs', 'exercises',
  'settings',
] as const;

/**
 * Round 33, asked by the user on 7 December 2026: after months of tests, everything goes and the
 * app starts for real. Run once by services/start-over. Kept: what is outside the database (the
 * coach's key, the sign-in of the online copy, whose older days stay there). Put back: the
 * workouts really done in the weeks before, as done workouts with no exercises, so they count and
 * weigh on nothing. The basic foods, the exercise library and the activity types are added again
 * by the caller; the starting plan is marked as given, so the week is the user's own.
 *
 * An empty database (a new phone) has nothing to clear and nothing is added: false.
 */
export async function startOver(db: SQLiteDatabase): Promise<boolean> {
  const used = await db.getFirstAsync<{ used: number }>(
    'SELECT EXISTS (SELECT 1 FROM settings) OR EXISTS (SELECT 1 FROM entries) OR EXISTS (SELECT 1 FROM workouts) AS used',
  );
  if (!used?.used) return false;
  await db.withExclusiveTransactionAsync(async (tx) => {
    for (const table of TABLES) await tx.execAsync(`DELETE FROM ${table};`);
    await tx.execAsync('DELETE FROM sqlite_sequence;');
    for (const w of pastWorkouts()) {
      const [y, m, d] = w.date.split('-').map(Number);
      const start = new Date(y, m - 1, d, w.hour, 0, 0);
      const end = new Date(start.getTime() + MINUTES * 60_000);
      await tx.runAsync(
        'INSERT INTO workouts (day_id, name, date, started_at, ended_at, notes) VALUES (NULL, ?, ?, ?, ?, NULL)',
        w.name,
        w.date,
        start.toISOString(),
        end.toISOString(),
      );
    }
    // The plan of the first days is not put in again: the user makes their own.
    await tx.runAsync("INSERT INTO settings (key, value) VALUES ('planSeeded', '1')");
  });
  return true;
}
