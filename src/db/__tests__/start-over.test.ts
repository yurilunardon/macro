import { describe, expect, it, vi } from 'vitest';

import { migrateDatabase } from '../schema';
import { pastWorkouts, startOver } from '../start-over';
import { createTestDatabase } from './test-database';

vi.mock('expo-sqlite', () => ({ useSQLiteContext: () => null }));
vi.mock('expo-document-picker', () => ({}));
vi.mock('expo-file-system', () => ({ File: class {}, Paths: {} }));
vi.mock('expo-sharing', () => ({}));

describe('starting over', () => {
  it('keeps four workouts a week from 26 October, less 4 and 6 December', () => {
    const list = pastWorkouts();
    expect(list).toHaveLength(22);
    expect(list[0]).toEqual({ date: '2026-10-26', name: 'Braccia e spalle', hour: 21 });
    expect(list.slice(0, 4).map((w) => [w.date, w.name])).toEqual([
      ['2026-10-26', 'Braccia e spalle'],
      ['2026-10-28', 'Petto'],
      ['2026-10-30', 'Schiena'],
      ['2026-11-01', 'Gambe'],
    ]);
    expect(list.slice(-2).map((w) => [w.date, w.name])).toEqual([
      ['2026-11-30', 'Braccia e spalle'],
      ['2026-12-02', 'Petto'],
    ]);
  });

  it('leaves an empty database alone', async () => {
    const db = createTestDatabase();
    await db.execAsync('PRAGMA foreign_keys = ON;');
    await migrateDatabase(db);
    await db.execAsync('DELETE FROM settings; DELETE FROM foods; DELETE FROM exercises;');
    expect(await startOver(db)).toBe(false);
    expect(await db.getFirstAsync('SELECT COUNT(*) AS n FROM workouts')).toEqual({ n: 0 });
  });

  it('clears a used diary and puts back the workouts done, with nothing in them', async () => {
    const db = createTestDatabase();
    await db.execAsync('PRAGMA foreign_keys = ON;');
    await migrateDatabase(db);
    await db.runAsync("INSERT INTO entries (date, meal, name, unit, quantity, kcal, protein, carbs, fat, created_at) VALUES ('2026-12-01', 'lunch', 'Pasta', 'g', 100, 350, 12, 70, 2, '2026-12-01T12:00:00Z')");
    await db.runAsync("INSERT INTO weights (date, kg) VALUES ('2026-12-01', 78)");
    await db.runAsync("INSERT INTO workouts (name, date, started_at, ended_at) VALUES ('Push', '2026-12-01', '2026-12-01T20:00:00Z', '2026-12-01T21:00:00Z')");
    expect(await startOver(db)).toBe(true);
    const count = async (table: string) => ((await db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`)) ?? { n: -1 }).n;
    expect(await count('entries')).toBe(0);
    expect(await count('weights')).toBe(0);
    expect(await count('foods')).toBe(0);
    expect(await count('workouts')).toBe(22);
    expect(await count('workout_exercises')).toBe(0);
    expect(await db.getAllAsync('SELECT key, value FROM settings')).toEqual([{ key: 'planSeeded', value: '1' }]);
  });
});
