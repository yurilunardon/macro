import { describe, expect, it } from 'vitest';

import { parseSupplementDay, supplementDayQuestion, type DayDose } from '../coach-supplements';

const doses: DayDose[] = [
  { supplementId: 1, index: 0, name: 'Creatina', dose: '5 g', time: '07:30', contents: null, note: null },
  { supplementId: 2, index: 0, name: 'Omega 3', dose: '2 capsule', time: '13:00', contents: '300 mg EPA+DHA', note: null },
  { supplementId: 3, index: 0, name: 'Whey', dose: '1 misurino', time: '22:30', contents: null, note: null },
];

describe('supplements of the day', () => {
  it('names every dose with its code in the question', () => {
    const q = supplementDayQuestion('2026-12-02', 'mercoledì', 'Pranzo alle 13:30', doses, ['21:00 Push']);
    expect(q).toContain('[1.0] 07:30 Creatina 5 g');
    expect(q).toContain('(contiene: 300 mg EPA+DHA)');
    expect(q).toContain('21:00 Push');
  });

  it('keeps moves to known doses with a new time, and skips', () => {
    const json = JSON.stringify({
      moves: [
        { dose: '1.0', time: '13:30', why: 'Con la pasta.' },
        { dose: '[2.0]', time: '13:00', why: 'Già bene.' },
        { dose: '3.0', skip: true, why: 'Ceni con carne.' },
        { dose: '9.0', time: '10:00', why: 'Non esiste.' },
        { dose: '1.0', time: '25:00', why: 'Doppio.' },
      ],
    });
    expect(parseSupplementDay(json, doses)).toEqual([
      { supplementId: 1, index: 0, name: 'Creatina', dose: '5 g', from: '07:30', to: '13:30', why: 'Con la pasta.' },
      { supplementId: 3, index: 0, name: 'Whey', dose: '1 misurino', from: '22:30', to: null, why: 'Ceni con carne.' },
    ]);
  });

  it('reads 9.5 as 09:05 only when written so, and refuses what is not JSON', () => {
    expect(parseSupplementDay(JSON.stringify({ moves: [{ dose: '1.0', time: '9:05', why: '' }] }), doses)?.[0].to).toBe('09:05');
    expect(parseSupplementDay('nope', doses)).toBeNull();
  });
});
