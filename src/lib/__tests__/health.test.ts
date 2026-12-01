import { describe, expect, it } from 'vitest';

import { parseHealthDate, parseHealthNumber, parseHealthSamples, samplesFromLists, sleepStage, splitByKind } from '../health';

describe('parseHealthSamples', () => {
  it('reads start|end|value lines, with or without units', () => {
    const { samples, skipped } = parseHealthSamples(
      '2026-12-01T10:24:05+01:00|2026-12-01T10:24:05+01:00|128\n2026-12-01T10:25:00+01:00|2026-12-01T10:26:00+01:00|4,5 kcal\n\nnonsense\n',
    );
    expect(skipped).toBe(1);
    expect(samples).toHaveLength(2);
    expect(samples[0]).toMatchObject({ start: '2026-12-01T09:24:05.000Z', value: 128, text: null });
    expect(samples[1]).toMatchObject({ value: 4.5, text: 'kcal' });
  });

  it('keeps the words of a sleep stage', () => {
    const { samples } = parseHealthSamples('2026-12-01T01:00:00+01:00|2026-12-01T01:40:00+01:00|Profondo');
    expect(samples[0]).toMatchObject({ value: null, text: 'Profondo' });
    expect(sleepStage(samples[0].text)).toBe('deep');
    expect(sleepStage('Sonno REM')).toBe('rem');
    expect(sleepStage('Asleep Core')).toBe('core');
  });

  it('reads the dates Shortcuts writes when the format is left as it is', () => {
    expect(parseHealthDate('1 dic 2026, 10:24')?.getHours()).toBe(10);
    expect(parseHealthDate('1 dic 2026 alle 10:24:05')?.getSeconds()).toBe(5);
    expect(parseHealthDate('ieri')).toBeNull();
  });

  it('reads numbers written the Italian or the English way', () => {
    expect(parseHealthNumber('1.234,5 kcal')).toBe(1234.5);
    expect(parseHealthNumber('1,234.5')).toBe(1234.5);
    expect(parseHealthNumber('0.45')).toBe(0.45);
    expect(parseHealthNumber('12.345')).toBe(12.345);
    expect(parseHealthNumber('REM')).toBeNull();
    expect(parseHealthNumber('12.345', true)).toBe(12345);
    expect(parseHealthNumber('845', true)).toBe(845);
  });
});

describe('splitByKind', () => {
  it('sends each line to the kind written at its start', () => {
    const parts = splitByKind('heart_rate|2026-12-01T10:00:00Z|2026-12-01T10:00:00Z|120\nsteps|2026-12-01T10:00:00Z|2026-12-01T11:00:00Z|1.200\n2026-12-01T10:00:00Z|2026-12-01T10:00:00Z|5', 'other');
    expect([...parts.keys()]).toEqual(['heart_rate', 'steps', 'other']);
    expect(parseHealthSamples(parts.get('steps')!, true).samples[0].value).toBe(1200);
  });
});

describe('samplesFromLists', () => {
  it('zips starts, ends and values, in order', () => {
    const s = samplesFromLists(['2026-12-01T10:00:00Z', '2026-12-01T10:00:05Z', 'bad'], [], ['120', '125.5', '1'], false);
    expect(s.map((x) => [x.start, x.end, x.value])).toEqual([
      ['2026-12-01T10:00:00.000Z', '2026-12-01T10:00:00.000Z', 120],
      ['2026-12-01T10:00:05.000Z', '2026-12-01T10:00:05.000Z', 125.5],
    ]);
    expect(samplesFromLists(['2026-12-01T01:00:00Z'], ['2026-12-01T01:30:00Z'], ['REM'])[0]).toMatchObject({ value: null, text: 'REM' });
  });
});
