import { describe, expect, it } from 'vitest';

import { loadPace, loadPoints, loadSummary } from '../loads';
import type { LoggedSet } from '../training';

const set = (weight: number | null, extra: Partial<LoggedSet> = {}) => ({ weight, reps: 8, done: true, type: 'normal', ...extra }) as LoggedSet;

describe('loads', () => {
  it('takes the heaviest work set of each session, oldest first, warm-ups and empty sessions left out', () => {
    const points = loadPoints([
      { date: '2026-11-10', sets: [set(60, { type: 'warmup' }), set(85), set(82.5)] },
      { date: '2026-11-03', sets: [set(80), set(100, { done: false })] },
      { date: '2026-11-07', sets: [set(null)] },
    ]);
    expect(points).toEqual([
      { date: '2026-11-03', kg: 80 },
      { date: '2026-11-10', kg: 85 },
    ]);
  });

  it('counts the steps up, how often and by how much', () => {
    const s = loadSummary(
      [
        { date: '2026-10-01', kg: 80 },
        { date: '2026-10-08', kg: 82.5 },
        { date: '2026-10-15', kg: 82.5 },
        { date: '2026-10-22', kg: 80 },
        { date: '2026-10-31', kg: 85 },
      ],
      '2026-11-04',
    );
    expect(s).toMatchObject({ first: 80, current: 85, gain: 5, increases: 2, everyDays: 15, step: 2.5, stalledDays: 4 });
    expect(loadPace(s!)).toBe('un salto ogni 15 giorni');
  });

  it('says when it has been still for weeks', () => {
    const s = loadSummary(
      [
        { date: '2026-10-01', kg: 45 },
        { date: '2026-10-08', kg: 47.5 },
        { date: '2026-11-04', kg: 47.5 },
      ],
      '2026-11-05',
    );
    expect(loadPace(s!)).toBe('fermo da 4 settimane');
    expect(loadSummary([], '2026-11-05')).toBeNull();
  });
});
