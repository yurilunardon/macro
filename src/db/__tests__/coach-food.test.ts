import { describe, expect, it, vi } from 'vitest';

import { snapshotText } from '@/lib/coach';

import { getCoachSnapshot } from '../coach';
import { migrateDatabase } from '../schema';
import { createTestDatabase } from './test-database';

vi.mock('expo-sqlite', () => ({ useSQLiteContext: () => null }));
vi.mock('expo-document-picker', () => ({}));
vi.mock('expo-file-system', () => ({ File: class {}, Paths: {} }));
vi.mock('expo-sharing', () => ({}));

describe('the coach and the food', () => {
  it('sees what was eaten, meal by meal, not only the totals', async () => {
    const db = createTestDatabase();
    await db.execAsync('PRAGMA foreign_keys = ON;');
    await migrateDatabase(db);
    const add = (meal: string, name: string, quantity: number, kcal: number, p: number, c: number, f: number) =>
      db.runAsync(
        "INSERT INTO entries (date, meal, name, unit, quantity, kcal, protein, carbs, fat, created_at) VALUES ('2026-12-07', ?, ?, 'g', ?, ?, ?, ?, ?, '2026-12-07T08:00:00Z')",
        meal,
        name,
        quantity,
        kcal,
        p,
        c,
        f,
      );
    await add('breakfast', 'Yogurt greco', 170, 100, 17, 6, 0);
    await add('lunch', 'Pasta', 100, 371, 13, 75, 2);
    const snapshot = await getCoachSnapshot(db, '2026-12-07');
    expect(snapshot.days.at(-1)?.meals).toEqual([
      { meal: 'Colazione', foods: ['Yogurt greco 170 g: 100 kcal, P17 C6 G0'] },
      { meal: 'Pranzo', foods: ['Pasta 100 g: 371 kcal, P13 C75 G2'] },
    ]);
    const text = snapshotText(snapshot);
    expect(text).toContain('    Colazione: Yogurt greco 170 g: 100 kcal, P17 C6 G0');
  });
});
