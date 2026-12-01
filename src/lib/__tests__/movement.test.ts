import { describe, expect, it } from 'vitest';

import type { ActivityType, AgendaItem, Occurrence } from '../calendar';
import { computeMovement, usualActive, withMovement } from '../movement';

const type = (id: number, ref: string, name: string, minutes: number, kcalPerHour: number | null): ActivityType => ({
  id, ref, name, symbol: 's', color: 'green', minutes, kcalPerHour, archived: false,
});
const types = new Map([
  [1, type(1, 'gym', 'Palestra', 60, 200)],
  [2, type(2, 'volleyball', 'Pallavolo', 90, 300)],
]);
const occ = (typeId: number, time: string | null, minutes: number | null = null): Occurrence => ({
  key: `${typeId}-${time}`, recordId: null, planId: 1, typeId, date: '2026-12-01', time, minutes, dayId: null, note: null, status: 'planned',
});
const activity = (o: Occurrence, status: 'planned' | 'done' | 'skipped' = 'planned'): AgendaItem => ({ kind: 'activity', key: o.key, occurrence: o, status, dayId: null });
const now = new Date('2026-12-01T12:00:00');

describe('computeMovement', () => {
  it('counts the Watch at 70%, weights at 50%, and estimates what it did not see', () => {
    const m = computeMovement({
      agenda: [activity(occ(1, '18:00')), activity(occ(2, '21:00'))],
      types,
      gymTypeId: 1,
      watch: [{ start: '2026-12-01T18:02:00', end: '2026-12-01T19:05:00', kcal: 312, type: 'traditionalStrengthTraining' }],
      activeOutside: null,
      usual: null,
      now,
    });
    // The gym is the Watch's (+156); volleyball, without it, is 300 kcal/h for 90 minutes.
    expect(m.items).toEqual([
      { label: 'Pesi', kcal: 156, estimated: false, detail: '18:02–19:05 · il Watch ha misurato 312 kcal, coi pesi ne contiamo metà' },
      { label: 'Pallavolo', kcal: 450, estimated: true, detail: '21:00 · 1 h 30 × 300 kcal all’ora, senza Watch. Lo cambi in Tipi di attività' },
    ]);
    expect(m.total).toBe(606);
    expect(m.estimated).toBe(true);
  });

  it('drops what was skipped, and adds only what goes past a usual day', () => {
    const m = computeMovement({
      agenda: [activity(occ(2, '21:00'), 'skipped')],
      types,
      gymTypeId: 1,
      watch: [],
      activeOutside: 700,
      usual: 450,
      now,
    });
    expect(m.items).toEqual([{ label: 'Più movimento del solito', kcal: 105, estimated: false, detail: 'il Watch: 250 kcal attive più del solito, ne contiamo il 70% oltre 100' }]);
  });

  it('estimates a workout logged without the Watch from its length', () => {
    const m = computeMovement({
      agenda: [{ kind: 'workout', key: 'w1', occurrence: null, workout: { id: 1, name: 'Pull', date: '2026-12-01', startedAt: '2026-12-01T10:00:00', endedAt: '2026-12-01T11:30:00', dayId: null, workSets: 17 } }],
      types,
      gymTypeId: 1,
      watch: [],
      activeOutside: null,
      usual: null,
      now,
    });
    expect(m.items).toEqual([{ label: 'Pull', kcal: 300, estimated: true, detail: 'senza Watch: 1 h 30 × 200 kcal all’ora' }]);
  });
});

describe('withMovement and usualActive', () => {
  it('adds the energy to the carbohydrates', () => {
    expect(withMovement({ kcal: 2250, carbs: 220, protein: 170 }, { items: [], total: 400, estimated: false })).toEqual({ kcal: 2650, carbs: 320, protein: 170 });
  });

  it('needs at least 5 days to know the usual', () => {
    const days = ['2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30'];
    const byDay = new Map(days.map((d, i) => [d, 400 + i * 20]));
    expect(usualActive(byDay, '2026-12-01', days)).toBeCloseTo(450);
    expect(usualActive(byDay, '2026-11-28', days)).toBeNull();
  });
});
