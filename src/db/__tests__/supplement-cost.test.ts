import { describe, expect, it, vi } from 'vitest';

import { doseCostOn, packageOn, type SupplementPackage } from '@/lib/supplements';

import { readBackup, restoreBackup } from '../backup';
import { migrateDatabase } from '../schema';
import { addSupplement, getPackages, getSpending, setDoseTaken, updateSupplement, type SupplementInput } from '../supplements';
import { createTestDatabase } from './test-database';

vi.mock('expo-sqlite', () => ({ useSQLiteContext: () => null }));
vi.mock('expo-document-picker', () => ({}));
vi.mock('expo-file-system', () => ({ File: class {}, Paths: {} }));
vi.mock('expo-sharing', () => ({}));

const KILO: SupplementPackage = { supplementId: 1, from: '2026-12-01', amount: 1000, price: 25 };
const HALF: SupplementPackage = { supplementId: 1, from: '2026-12-15', amount: 500, price: 10 };

describe('cost of a dose', () => {
  it('takes the package in use that day, the first one before it', () => {
    expect(packageOn([KILO, HALF], '2026-11-20')).toBe(KILO);
    expect(packageOn([KILO, HALF], '2026-12-14')).toBe(KILO);
    expect(packageOn([KILO, HALF], '2026-12-15')).toBe(HALF);
    expect(packageOn([], '2026-12-15')).toBeNull();
  });

  it('is the package price over its amount, times the dose', () => {
    expect(doseCostOn({ dose: 5 }, [KILO, HALF], '2026-12-10')).toBeCloseTo(0.125);
    expect(doseCostOn({ dose: 5 }, [KILO, HALF], '2026-12-20')).toBeCloseTo(0.1);
  });
});

const CREATINE: SupplementInput = { name: 'Creatina', dose: 5, unit: 'g', schedule: 'daily', weekdays: [], times: ['07:30'], packageAmount: 1000, packagePrice: 25 };

describe('spending', () => {
  it('counts each dose at the package of its day, a new package from the day it is written', async () => {
    const db = createTestDatabase();
    await db.execAsync('PRAGMA foreign_keys = ON;');
    await migrateDatabase(db);
    const id = await addSupplement(db, CREATINE, '2026-12-01');
    await setDoseTaken(db, id, '2026-12-01', 0, true);
    await setDoseTaken(db, id, '2026-12-02', 0, true);
    // Same day, a fix of the price: the day's package is corrected, not doubled.
    await updateSupplement(db, id, { ...CREATINE, packageAmount: 500, packagePrice: 10 }, '2026-12-03');
    await updateSupplement(db, id, { ...CREATINE, packageAmount: 500, packagePrice: 12 }, '2026-12-03');
    await setDoseTaken(db, id, '2026-12-03', 0, true);
    expect((await getPackages(db, id)).map((p) => [p.from, p.amount, p.price])).toEqual([
      ['2026-12-01', 1000, 25],
      ['2026-12-03', 500, 12],
    ]);
    const spent = (await getSpending(db, '2026-12-01', '2026-12-31')).get(id);
    expect(spent?.doses).toBe(3);
    expect(spent?.spent).toBeCloseTo(0.125 * 2 + 0.12);
    // Unchanged package: nothing new kept.
    await updateSupplement(db, id, { ...CREATINE, packageAmount: 500, packagePrice: 12, note: 'con colazione' }, '2026-12-05');
    expect(await getPackages(db, id)).toHaveLength(2);
  });

  it('keeps the packages through a backup', async () => {
    const db = createTestDatabase();
    await db.execAsync('PRAGMA foreign_keys = ON;');
    await migrateDatabase(db);
    const id = await addSupplement(db, CREATINE, '2026-12-01');
    await updateSupplement(db, id, { ...CREATINE, packageAmount: 500, packagePrice: 10 }, '2026-12-15');
    const backup = await readBackup(db);
    await restoreBackup(db, backup);
    expect((await getPackages(db, id)).map((p) => p.from)).toEqual(['2026-12-01', '2026-12-15']);
  });
});
