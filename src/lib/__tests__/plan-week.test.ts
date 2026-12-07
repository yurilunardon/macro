import { describe, expect, it } from 'vitest';

import type { ActivityPlan, ActivityType } from '../calendar';
import { dayActivities, dayAgenda, supplementMoments, type PlanWeekInput } from '../plan-week';
import type { Supplement } from '../supplements';

const type = (id: number, name: string, color: ActivityType['color']): ActivityType => ({ id, ref: null, name, symbol: 'circle', color, minutes: 90, kcalPerHour: null, archived: false });
const plan = (id: number, typeId: number, weekdays: number[], time: string | null, note: string | null = null): ActivityPlan => ({
  id,
  typeId,
  weekdays,
  time,
  minutes: 90,
  dayId: null,
  note,
  startDate: '2026-01-01',
  endDate: null,
});
const supplement = (id: number, name: string, change: Partial<Supplement>): Supplement => ({
  id,
  name,
  dose: 1,
  unit: 'capsule',
  timesPerDay: 1,
  schedule: 'daily',
  weekdays: [],
  everyDays: null,
  onceOn: null,
  times: ['13:00'],
  remind: true,
  contents: null,
  note: null,
  packageAmount: null,
  packagePrice: null,
  position: 0,
  archived: false,
  startedOn: '2026-12-01',
  nutrition: null,
  ...change,
});

const input: PlanWeekInput = {
  types: [type(1, 'Palestra', 'green'), type(2, 'Pallavolo', 'orange'), type(3, 'Partita', 'red')],
  plans: [plan(1, 1, [3], '21:00', 'Push'), plan(2, 2, [2, 4], '21:00')],
  records: [{ id: 9, typeId: 3, planId: null, date: '2026-12-05', time: '19:30', minutes: 120, dayId: null, note: null, status: 'planned', title: 'Fuel - Rivali' }],
  dayNames: new Map(),
  weighIn: { enabled: true, schedule: 'daily', weekdays: [], time: '07:05' },
  work: { enabled: true, weekdays: [1, 2, 3, 4, 5], from: '09:00', to: '18:00' },
  supplements: [
    supplement(1, 'Creatina', { times: ['07:30'] }),
    supplement(2, 'Vitamina D3 + K2', { schedule: 'every', everyDays: 2 }),
    supplement(3, 'Whey', { schedule: 'active', times: ['22:45'] }),
    supplement(4, 'Magnesio', { times: ['23:30'] }),
  ],
};

describe('dayActivities', () => {
  it('names a gym plan by its note and adds the one-offs of the date', () => {
    expect(dayActivities(input, '2026-12-02').map((a) => a.label)).toEqual(['Push']);
    expect(dayActivities(input, '2026-12-05').map((a) => [a.label, a.single])).toEqual([['Fuel - Rivali', true]]);
  });
  it('leaves out a plan taken off that day', () => {
    const off = { ...input, records: [{ ...input.records[0], id: 10, planId: 1, date: '2026-12-02', status: 'cancelled' as const }] };
    expect(dayActivities(off, '2026-12-02')).toEqual([]);
  });
});

describe('dayAgenda', () => {
  it('puts a Wednesday in order of time', () => {
    expect(dayAgenda(input, '2026-12-02').map((i) => `${i.time} ${i.title}`)).toEqual([
      '07:05 Pesata',
      '07:30 Creatina',
      '09:00 Lavoro',
      '13:00 Vitamina D3 + K2',
      '21:00 Push',
      '22:45 Whey',
      '23:30 Magnesio',
    ]);
  });
  it('says when a supplement is every other day, and leaves the training one off rest days', () => {
    const monday = dayAgenda(input, '2026-11-30');
    expect(monday.find((i) => i.title === 'Vitamina D3 + K2')?.detail).toBe('1 capsula · a giorni alterni');
    expect(monday.some((i) => i.title === 'Whey')).toBe(false);
  });
});

describe('supplementMoments', () => {
  it('groups the names by moment of the day', () => {
    expect(supplementMoments(input.supplements)).toEqual([
      { moment: 'Mattina', names: ['Creatina'] },
      { moment: 'Pranzo', names: ['Vitamina D3 + K2'] },
      { moment: 'Sera', names: ['Whey'] },
      { moment: 'Prima di dormire', names: ['Magnesio'] },
    ]);
  });
});
