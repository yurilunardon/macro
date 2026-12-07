import { getWeightsSince } from '@/db/body';
import { getDayPlans } from '@/db/days';
import { getDailyTotals } from '@/db/entries';
import { useLiveQuery } from '@/db/live';
import { getDoseTicks, getDosesTaken, getSpending, getSupplements } from '@/db/supplements';
import type { WorkoutSummary } from '@/db/workouts';
import { useAgenda } from '@/hooks/use-agenda';
import { busyDates, summarizeActivity, type AgendaItem } from '@/lib/calendar';
import { daysBetween, daysFrom, type DateKey } from '@/lib/dates';
import { comparison } from '@/lib/highlights';
import { buckets, periodRange, type Period } from '@/lib/report';
import { summarizePeriod, type StatDay } from '@/lib/stats';
import { adherence, percent } from '@/lib/supplements';
import { averageClock, partsOfDay, tickTimes, workoutTimes } from '@/lib/timeline';

/** Logged days within ±10% of the calorie target. */
function onTarget(days: readonly StatDay[]): number {
  return days.filter((d) => d.kcal > 0 && d.targetKcal > 0 && Math.abs(d.kcal - d.targetKcal) <= d.targetKcal * 0.1).length;
}

/**
 * Everything the report says about one period, each number with the same stretch of the period
 * before: the highlights page and each card's own page read it from here.
 */
export function useReport(period: Period, anchor: DateKey, today: DateKey, history: readonly WorkoutSummary[] | null) {
  const range = periodRange(period, anchor);
  const cmp = comparison(period, anchor, today);
  const { data, agenda, types } = useAgenda(cmp.before.from, range.to, today);
  const gymTypeId = data?.gymTypeId ?? null;
  const allTypes = data?.types ?? [];
  const move = summarizeActivity(agenda, allTypes, gymTypeId, cmp.now.from, cmp.now.to);
  const moveBefore = summarizeActivity(agenda, allTypes, gymTypeId, cmp.before.from, cmp.before.to);
  const elapsed = cmp.now.from <= cmp.now.to ? daysBetween(cmp.now.from, cmp.now.to) + 1 : 0;

  // Food, weight and supplements: the days to come have nothing logged yet.
  const { data: logged } = useLiveQuery(
    `report:${cmp.before.from}:${cmp.now.to}`,
    async (database) => {
      const dates = cmp.now.from <= cmp.now.to ? daysFrom(cmp.now.from, cmp.now.to) : [];
      const datesBefore = daysFrom(cmp.before.from, cmp.before.to);
      const all = [...datesBefore, ...dates];
      const [totals, plans, weights, supplements, doses, dosesBefore, spending, spendingBefore, ticks] = await Promise.all([
        getDailyTotals(database, cmp.before.from, cmp.now.to),
        getDayPlans(database, all),
        getWeightsSince(database, cmp.before.from),
        getSupplements(database, { archived: true }),
        getDosesTaken(database, cmp.now.from, cmp.now.to),
        getDosesTaken(database, cmp.before.from, cmp.before.to),
        getSpending(database, cmp.now.from, cmp.now.to),
        getSpending(database, cmp.before.from, cmp.before.to),
        getDoseTicks(database, cmp.now.from, cmp.now.to),
      ]);
      const eaten = new Map(totals.map((t) => [t.date, t]));
      const day = (date: DateKey): StatDay => {
        const t = eaten.get(date);
        const target = plans.get(date)?.targets;
        return { date, kcal: t?.kcal ?? 0, protein: t?.protein ?? 0, carbs: t?.carbs ?? 0, fat: t?.fat ?? 0, targetKcal: target?.kcal ?? 0, targetProtein: target?.protein ?? 0 };
      };
      return {
        dates,
        datesBefore,
        food: dates.map(day),
        foodBefore: datesBefore.map(day),
        weights: weights.filter((w) => w.date <= cmp.now.to),
        supplements,
        doses,
        dosesBefore,
        spending,
        spendingBefore,
        ticks,
      };
    },
    ['food', 'body', 'settings', 'calendar'],
  );

  // The gym: the workouts of the stretch and of the same stretch before.
  const workouts = (history ?? []).filter((w) => w.date >= cmp.now.from && w.date <= cmp.now.to);
  const workoutsBefore = (history ?? []).filter((w) => w.date >= cmp.before.from && w.date <= cmp.before.to).length;
  const records = workouts.reduce((sum, w) => sum + w.records, 0);
  const workSets = workouts.reduce((sum, w) => sum + w.workSets, 0);
  const byDay = new Map<string, number>();
  for (const w of workouts) byDay.set(w.name, (byDay.get(w.name) ?? 0) + 1);
  const gymDays = [...byDay.entries()].sort((a, b) => b[1] - a[1]);

  const food = logged ? summarizePeriod(logged.food) : null;
  const foodBefore = logged ? summarizePeriod(logged.foodBefore) : null;

  // The weight from the last weigh-in before the period, or its first one.
  const allWeights = logged?.weights ?? [];
  const weighIns = allWeights.filter((w) => w.date >= cmp.now.from);
  const lastWeight = weighIns[weighIns.length - 1] ?? null;
  const startWeight = [...allWeights].reverse().find((w) => w.date < cmp.now.from) ?? weighIns[0] ?? null;
  const weightChange = lastWeight && startWeight && lastWeight.date !== startWeight.date ? lastWeight.kg - startWeight.kg : null;

  const busy = busyDates(agenda);
  const supplementRows = (logged?.supplements ?? [])
    .map((s) => ({
      supplement: s,
      result: adherence(s, logged?.doses ?? new Map(), logged?.dates ?? [], busy, today),
      before: adherence(s, logged?.dosesBefore ?? new Map(), logged?.datesBefore ?? [], busy, today),
      spent: logged?.spending.get(s.id)?.spent ?? 0,
      taken: (logged?.dates ?? []).reduce((sum, d) => sum + (logged?.doses.get(`${s.id}:${d}`) ?? 0), 0),
      at: averageClock(tickTimes((logged?.ticks ?? []).filter((t) => t.supplementId === s.id))),
    }))
    .filter((r) => r.result.due > 0 || r.taken > 0 || r.spent > 0);
  const sumOf = (pick: (r: (typeof supplementRows)[number]) => { due: number; taken: number }) =>
    supplementRows.reduce((acc, r) => ({ due: acc.due + pick(r).due, taken: acc.taken + pick(r).taken }), { due: 0, taken: 0 });
  const dosesPercent = percent(sumOf((r) => r.result));
  const dosesPercentBefore = percent(sumOf((r) => r.before));
  // Each dose at the price of the package in use that day (round 33), not what was bought.
  const spent = [...(logged?.spending.values() ?? [])].reduce((sum, x) => sum + x.spent, 0);
  const spentBefore = [...(logged?.spendingBefore.values() ?? [])].reduce((sum, x) => sum + x.spent, 0);

  // The chart of the activities: per part of the period, the done ones of each kind stacked.
  const bars = buckets(period, anchor).map((b) => {
    const counts = new Map<number, number>();
    for (const t of summarizeActivity(agenda, allTypes, gymTypeId, b.from, b.to).byType) counts.set(t.typeId, t.count);
    return { ...b, counts, total: [...counts.values()].reduce((sum, n) => sum + n, 0) };
  });

  // What was done, newest first.
  const log: AgendaItem[] = [];
  for (const date of [...(cmp.now.from <= cmp.now.to ? daysFrom(cmp.now.from, cmp.now.to) : [])].reverse()) {
    for (const item of [...(agenda.get(date) ?? [])].reverse()) {
      if (item.kind === 'workout' ? item.workout.endedAt !== null : item.status === 'done') log.push(item);
    }
  }

  const startTimes = workoutTimes(agenda, cmp.now.from, cmp.now.to);

  return {
    ready: data !== undefined && logged !== undefined && history !== null,
    range,
    cmp,
    elapsed,
    types,
    gymTypeId,
    dayNames: data?.dayNames ?? new Map<number, string>(),
    move,
    moveBefore,
    bars,
    log,
    gym: { workouts, before: workoutsBefore, records, workSets, days: gymDays, startTimes, usualStart: averageClock(startTimes), parts: partsOfDay(startTimes) },
    food: {
      days: logged?.food ?? [],
      summary: food,
      onTarget: logged ? onTarget(logged.food) : 0,
      onTargetBefore: logged ? onTarget(logged.foodBefore) : 0,
      loggedDays: food?.loggedDays ?? 0,
      averageBefore: foodBefore?.average ?? null,
    },
    weight: { points: weighIns, last: lastWeight, start: startWeight, change: weightChange },
    supplements: { rows: supplementRows, percent: dosesPercent, percentBefore: dosesPercentBefore, spent, spentBefore },
  };
}

export type Report = ReturnType<typeof useReport>;
