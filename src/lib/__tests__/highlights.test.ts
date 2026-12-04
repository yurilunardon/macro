import { describe, expect, it } from 'vitest';

import { comparison, versus, weightPhrase } from '../highlights';

describe('comparison', () => {
  it('sets the days of a month going on against as many days of the month before', () => {
    const c = comparison('month', '2026-12-04', '2026-12-04');
    expect(c.now).toEqual({ from: '2026-12-01', to: '2026-12-04' });
    expect(c.before).toEqual({ from: '2026-11-01', to: '2026-11-04' });
    expect([c.partial, c.of, c.to, c.labels]).toEqual([true, 'di novembre', 'a novembre', ['dic', 'nov']]);
  });
  it('takes the whole of a month that is over, and a shorter month before stops at its end', () => {
    expect(comparison('month', '2026-11-10', '2026-12-04').before).toEqual({ from: '2026-10-01', to: '2026-10-31' });
    expect(comparison('month', '2026-03-31', '2026-03-31').before).toEqual({ from: '2026-02-01', to: '2026-02-28' });
  });
  it('says "ad" before a month starting with a vowel a', () => {
    expect(comparison('month', '2026-09-30', '2026-12-04').to).toBe('ad agosto');
  });
  it('counts a week from Monday', () => {
    const c = comparison('week', '2026-12-04', '2026-12-04');
    expect(c.now).toEqual({ from: '2026-11-30', to: '2026-12-04' });
    expect(c.before).toEqual({ from: '2026-11-23', to: '2026-11-27' });
  });
});

describe('versus', () => {
  const c = { name: 'ottobre', of: 'di ottobre' };
  it('says how many more or fewer, or the same', () => {
    expect(versus(21, 18, c)).toBe('3 in più di ottobre');
    expect(versus(8, 9, c)).toBe('1 in meno di ottobre');
    expect(versus(5, 5, c)).toBe('come ottobre');
    expect(versus(0, 0, c)).toBeNull();
  });
});

describe('weightPhrase', () => {
  it('says half a kilo in words', () => {
    expect(weightPhrase(-0.5)).toBe('Mezzo chilo in meno');
    expect(weightPhrase(1.2)).toBe('1,2 kg in più');
    expect(weightPhrase(0.04)).toBe('Peso stabile');
  });
});
