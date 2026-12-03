/**
 * The plan as a typical week (round 27, "Il piano" A + B): what each weekday holds, and one day as
 * an agenda in order of time — weigh-in, supplements, work, activities.
 */
import { planCovers, type ActivityColor, type ActivityPlan, type ActivityRecord, type ActivityType, type WorkHours } from './calendar';
import { weekdayOf, type DateKey } from './dates';
import { weighInDue, type WeighInPlan } from './plan';
import { dosesDue, formatDose, type Supplement } from './supplements';

export type PlanWeekInput = {
  types: readonly ActivityType[];
  plans: readonly ActivityPlan[];
  records: readonly ActivityRecord[];
  dayNames: ReadonlyMap<number, string>;
  weighIn: WeighInPlan;
  work: WorkHours;
  supplements: readonly Supplement[];
};

export type DayActivity = {
  key: string;
  typeId: number;
  /** "Push", "Pallavolo", the match's title. */
  label: string;
  time: string | null;
  minutes: number | null;
  color: ActivityColor;
  symbol: string;
  /** A one-off on that date (a match from the team's calendar), not a weekly plan. */
  single: boolean;
};

/** The activities of a date: the weekly plans covering it and the one-offs on it, by time. */
export function dayActivities(input: PlanWeekInput, date: DateKey): DayActivity[] {
  const types = new Map(input.types.map((t) => [t.id, t]));
  const cancelled = new Set(input.records.filter((r) => r.date === date && r.planId !== null && r.status === 'cancelled').map((r) => r.planId));
  const out: DayActivity[] = [];
  for (const plan of input.plans) {
    const type = types.get(plan.typeId);
    if (!type || type.archived || cancelled.has(plan.id) || !planCovers(plan, date)) continue;
    const label = plan.note?.trim() || (plan.dayId !== null ? input.dayNames.get(plan.dayId) : undefined) || type.name;
    out.push({ key: `p${plan.id}`, typeId: type.id, label, time: plan.time, minutes: plan.minutes ?? type.minutes, color: type.color, symbol: type.symbol, single: false });
  }
  for (const record of input.records) {
    const type = types.get(record.typeId);
    if (!type || record.date !== date || record.planId !== null || record.status === 'cancelled') continue;
    out.push({
      key: `r${record.id}`,
      typeId: type.id,
      label: record.title?.trim() || record.note?.trim() || type.name,
      time: record.time,
      minutes: record.minutes ?? type.minutes,
      color: type.color,
      symbol: type.symbol,
      single: true,
    });
  }
  return out.sort(byTime);
}

export type AgendaItem = {
  key: string;
  time: string | null;
  title: string;
  detail: string;
  color: ActivityColor | 'gray';
  symbol: string;
  open: { kind: 'weighIn' } | { kind: 'supplement'; id: number } | { kind: 'work' } | { kind: 'activity'; typeId: number; single: boolean };
};

/** One date of the plan in order of time; what has no time goes last. */
export function dayAgenda(input: PlanWeekInput, date: DateKey): AgendaItem[] {
  const items: AgendaItem[] = [];
  const activities = dayActivities(input, date);
  if (weighInDue(input.weighIn, date)) {
    items.push({
      key: 'weigh-in',
      time: input.weighIn.time,
      title: 'Pesata',
      detail: input.weighIn.schedule === 'daily' ? 'Ogni giorno' : 'Oggi sì',
      color: 'teal',
      symbol: 'scalemass.fill',
      open: { kind: 'weighIn' },
    });
  }
  const active = new Set<DateKey>(activities.length > 0 ? [date] : []);
  for (const s of input.supplements) {
    if (s.archived || s.schedule === 'asNeeded' || s.schedule === 'once') continue;
    // "Every N days" depends on the exact date: in a typical week it is shown, said as such.
    const due = s.schedule === 'every' ? s.timesPerDay : dosesDue({ ...s, startedOn: '0000-01-01' }, date, active);
    if (due === 0) continue;
    const when = s.schedule === 'every' ? ((s.everyDays ?? 1) === 2 ? 'a giorni alterni' : `ogni ${s.everyDays} giorni`) : s.schedule === 'active' ? 'quando ti alleni' : null;
    const detail = [formatDose(s.dose, s.unit), when].filter(Boolean).join(' · ');
    const times = s.times.slice(0, due);
    (times.length > 0 ? times : [null]).forEach((time, index) => {
      items.push({ key: `s${s.id}-${index}`, time, title: s.name, detail, color: 'purple', symbol: 'pills.fill', open: { kind: 'supplement', id: s.id } });
    });
  }
  if (input.work.enabled && input.work.weekdays.includes(weekdayOf(date))) {
    items.push({ key: 'work', time: input.work.from, title: 'Lavoro', detail: `Fino alle ${input.work.to}`, color: 'gray', symbol: 'briefcase.fill', open: { kind: 'work' } });
  }
  for (const a of activities) {
    const type = input.types.find((t) => t.id === a.typeId);
    const detail = [a.label !== type?.name ? type?.name : null, a.minutes ? lengthText(a.minutes) : null].filter(Boolean).join(' · ');
    items.push({ key: a.key, time: a.time, title: a.label, detail, color: a.color, symbol: a.symbol, open: { kind: 'activity', typeId: a.typeId, single: a.single } });
  }
  return items.sort(byTime);
}

/** The moment of the day a supplement's time falls in, to group them. */
export function supplementMoment(time: string | null): string {
  if (!time) return 'Quando capita';
  const hour = Number(time.slice(0, 2));
  if (hour >= 5 && hour < 11) return 'Mattina';
  if (hour >= 11 && hour < 15) return 'Pranzo';
  if (hour >= 15 && hour < 18) return 'Pomeriggio';
  if (hour >= 18 && hour < 23) return 'Sera';
  return 'Prima di dormire';
}

/** The supplements grouped by moment of the day, in order, each name once per moment. */
export function supplementMoments(supplements: readonly Supplement[]): { moment: string; names: string[] }[] {
  const order = ['Mattina', 'Pranzo', 'Pomeriggio', 'Sera', 'Prima di dormire', 'Quando capita'];
  const groups = new Map<string, string[]>();
  for (const s of supplements) {
    if (s.archived) continue;
    const times = s.schedule === 'asNeeded' || s.times.length === 0 ? [null] : s.times.slice(0, s.timesPerDay);
    for (const time of times) {
      const moment = supplementMoment(time);
      const names = groups.get(moment) ?? [];
      if (!names.includes(s.name)) names.push(s.name);
      groups.set(moment, names);
    }
  }
  return order.filter((m) => groups.has(m)).map((moment) => ({ moment, names: groups.get(moment) ?? [] }));
}

function byTime(a: { time: string | null }, b: { time: string | null }): number {
  if (a.time === b.time) return 0;
  if (a.time === null) return 1;
  if (b.time === null) return -1;
  return a.time < b.time ? -1 : 1;
}

function lengthText(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h === 0 ? `${m} min` : m === 0 ? `${h} h` : `${h} h ${String(m).padStart(2, '0')}`;
}
