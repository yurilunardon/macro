/** The report's highlights (round 29 F): what to compare a period with, and how to say it. */
import { addDays, daysBetween, formatMonthName, monthOf, type DateKey } from './dates';
import { formatNumber } from './format';
import { periodRange, shiftPeriod, type Period, type Range } from './report';

export type Comparison = {
  /** The days of the period counted: up to today while it is the current one. */
  now: Range;
  /** The same stretch of the period before: its first days too, while this one is not over. */
  before: Range;
  /** "ottobre", "la settimana prima", "il 2025". */
  name: string;
  /** "di ottobre", "della settimana prima", "del 2025". */
  of: string;
  /** "a ottobre", "alla settimana prima", "al 2025". */
  to: string;
  /** Short names for the two bars: "nov" and "ott", "questa" and "prima", "2026" and "2025". */
  labels: [string, string];
  /** Whether the period is still going on. */
  partial: boolean;
};

/**
 * A period against the one before. While a period is going on, it is set against as many days
 * of the one before, so the 4th of December does not lose to the whole of November.
 */
export function comparison(period: Period, anchor: DateKey, today: DateKey): Comparison {
  const range = periodRange(period, anchor);
  const previous = periodRange(period, shiftPeriod(period, anchor, -1));
  const partial = range.from <= today && today < range.to;
  const end = partial ? today : range.to;
  const length = daysBetween(range.from, end);
  const beforeEnd = partial ? addDays(previous.from, length) : previous.to;
  const before = { from: previous.from, to: beforeEnd < previous.to ? beforeEnd : previous.to };
  const now = { from: range.from, to: end };
  if (period === 'week') return { now, before, name: 'la settimana prima', of: 'della settimana prima', to: 'alla settimana prima', labels: ['questa', 'prima'], partial };
  if (period === 'month') {
    const name = formatMonthName(monthOf(previous.from)).toLowerCase();
    const short = (from: DateKey) => formatMonthName(monthOf(from)).slice(0, 3).toLowerCase();
    return { now, before, name, of: `di ${name}`, to: `${name.startsWith('a') ? 'ad' : 'a'} ${name}`, labels: [short(range.from), short(previous.from)], partial };
  }
  const year = previous.from.slice(0, 4);
  return { now, before, name: `il ${year}`, of: `del ${year}`, to: `al ${year}`, labels: [range.from.slice(0, 4), year], partial };
}

/** "3 in più di ottobre", "come ottobre"; null when there is nothing on either side. */
export function versus(now: number, before: number, c: Pick<Comparison, 'name' | 'of'>, unit = ''): string | null {
  if (now === 0 && before === 0) return null;
  const diff = Math.round(Math.abs(now - before) * 10) / 10;
  if (diff === 0) return `come ${c.name}`;
  return `${formatNumber(diff, diff % 1 === 0 ? 0 : 1)}${unit} in ${now > before ? 'più' : 'meno'} ${c.of}`;
}

/** How much a number moved, for putting first the cards that changed most. */
export function changeScore(now: number, before: number): number {
  if (now === before) return 0;
  return Math.abs(now - before) / Math.max(1, Math.abs(before));
}

/** "Mezzo chilo in meno", "1,2 kg in più", "Stabile". */
export function weightPhrase(change: number): string {
  const kg = Math.abs(change);
  if (kg < 0.1) return 'Peso stabile';
  const amount = Math.abs(kg - 0.5) < 0.05 ? 'Mezzo chilo' : kg >= 0.95 && kg < 1.05 ? 'Un chilo' : `${formatNumber(kg, 1)} kg`;
  return `${amount} in ${change < 0 ? 'meno' : 'più'}`;
}

/** The first letter up: a phrase that opens a sentence. */
export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
