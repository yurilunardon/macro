import { Stack, useRouter } from 'expo-router';
import type { SFSymbol } from 'expo-symbols';
import { memo, useEffect, useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ActivityBadge } from '@/components/activity-badge';
import { AppText } from '@/components/app-text';
import { ListGroup, Row, SectionFooter } from '@/components/card';
import { DayPager, useDayPager, type DayPageProps } from '@/components/day-pager';
import { Icon } from '@/components/icon';
import { ScreenScroll } from '@/components/screen';
import { WeekStrip } from '@/components/week-strip';
import { Radius, Spacing } from '@/constants/theme';
import { getCalendar } from '@/db/calendar';
import { useLiveQuery } from '@/db/live';
import { supplementSeed } from '@/hooks/supplement-seed';
import { getWeighInPlan, getWorkHours } from '@/db/plan';
import { getSetting } from '@/db/settings';
import { getSupplements } from '@/db/supplements';
import { useActivityColors } from '@/hooks/use-activity-colors';
import { useScrollTop } from '@/hooks/use-scroll-top';
import { useStableCallback } from '@/hooks/use-stable-callback';
import { useTheme } from '@/hooks/use-theme';
import { useToday } from '@/hooks/use-today';
import { formatWeekdays } from '@/lib/calendar';
import { addDays, formatShortDate, fromDateKey, weekOf, type DateKey } from '@/lib/dates';
import { dayActivities, dayAgenda, supplementMoments, type AgendaItem, type PlanWeekInput } from '@/lib/plan-week';

const ROW = 50;
const NAMES = ['Domenica', 'Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato'];

/**
 * A week of the plan, read once for all its days: the strip and the seven pages share it (the
 * same key, the same read).
 */
function usePlanWeek(monday: DateKey) {
  const { data } = useLiveQuery(
    `plan-week:${monday}`,
    async (database) => {
      const [calendar, supplements, weighIn, work] = await Promise.all([
        getCalendar(database, monday, addDays(monday, 6)),
        getSupplements(database),
        getWeighInPlan(database),
        getWorkHours(database),
      ]);
      return { calendar, supplements, weighIn, work };
    },
    ['calendar', 'settings', 'training'],
  );
  return useMemo(() => {
    if (!data) return null;
    const input: PlanWeekInput = {
      types: data.calendar.types,
      plans: data.calendar.plans,
      records: data.calendar.records,
      dayNames: data.calendar.dayNames,
      weighIn: data.weighIn,
      work: data.work,
      supplements: data.supplements,
    };
    // The longest day of the week: every card is as tall, so what is below stays put (round 30).
    const rows = Math.max(1, ...Array.from({ length: 7 }, (_, i) => dayAgenda(input, addDays(monday, i)).length));
    return { data, input, rows };
  }, [data, monday]);
}

/**
 * How many rows the fullest day has, from four weeks back to five ahead: every card is made as
 * tall, so the list under the days does not move as they slide (round 30).
 */
function usePlanRows(monday: DateKey): number {
  const from = addDays(monday, -28);
  const to = addDays(monday, 34);
  const { data } = useLiveQuery(
    `plan-rows:${monday}`,
    async (database) => {
      const [calendar, supplements, weighIn, work] = await Promise.all([getCalendar(database, from, to), getSupplements(database), getWeighInPlan(database), getWorkHours(database)]);
      const input: PlanWeekInput = { types: calendar.types, plans: calendar.plans, records: calendar.records, dayNames: calendar.dayNames, weighIn, work, supplements };
      return Math.max(1, ...Array.from({ length: 63 }, (_, i) => dayAgenda(input, addDays(from, i)).length));
    },
    ['calendar', 'settings', 'training'],
  );
  return data ?? 0;
}

/**
 * The plan behind the calendar (round 29 E, round 30): the week as in Alimentazione, and under it
 * one day at a time, as pages that slide like the calendar's, with all of it in order of time and
 * the same row for every thing. Below, one list for each part of the plan.
 */
export default function PlanScreen() {
  const router = useRouter();
  const today = useToday();
  const scroll = useScrollTop();
  const pager = useDayPager(today, null, scroll, { steady: true });
  const { date } = pager;
  const colors = useActivityColors();
  const rows = usePlanRows(weekOf(today)[0]);

  // The dots under the days of the week in sight: the colour of each day's first activity.
  const shown = usePlanWeek(weekOf(date)[0]);
  const dots = useMemo(() => {
    const map = new Map<DateKey, string>();
    if (shown) {
      for (const day of weekOf(date)) {
        const first = dayActivities(shown.input, day)[0];
        if (first) map.set(day, colors[first.color]);
      }
    }
    return map;
  }, [shown, date, colors]);

  const open = useStableCallback((item: AgendaItem) => {
    switch (item.open.kind) {
      case 'weighIn':
        return router.push('/calendar/weigh-in');
      case 'work':
        return router.push('/calendar/work');
      case 'supplement':
        return router.push({ pathname: '/supplement', params: { id: item.open.id } });
      case 'activity':
        return item.open.single ? router.push('/calendar/feed') : router.push({ pathname: '/calendar/activity-week', params: { type: item.open.typeId } });
    }
  });

  return (
    <ScreenScroll scroll={scroll}>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Menu icon="plus" accessibilityLabel="Aggiungi">
          <Stack.Toolbar.MenuAction icon="figure.run" onPress={() => router.push({ pathname: '/activity', params: { date } })}>
            Attività
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction icon="pills.fill" onPress={() => router.push('/supplement')}>
            Integratore
          </Stack.Toolbar.MenuAction>
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>

      <WeekStrip
        selected={date}
        today={today}
        dots={dots}
        pulse={pager.pulse}
        onSelect={pager.goTo}
        onChangeWeek={(direction) => pager.goTo(addDays(date, direction * 7))}
      />

      <DayPager pager={pager} today={today} renderDay={(day, page) => <PlanDay date={day} rows={rows} onOpen={open} {...page} />} />

      <PlanParts today={today} />
    </ScreenScroll>
  );
}

/** One day of the plan: its card, everything in order of time, the same row for every thing. */
const PlanDay = memo(function PlanDay({ date, rows, onOpen, onReady }: { date: DateKey; rows: number; onOpen: (item: AgendaItem) => void } & DayPageProps) {
  const theme = useTheme();
  const colors = useActivityColors();
  const week = usePlanWeek(weekOf(date)[0]);
  const ready = week !== null;
  useEffect(() => {
    if (ready) onReady(date);
  }, [ready, date, onReady]);
  const { items, main } = useMemo(
    () => (week ? { items: dayAgenda(week.input, date), main: dayActivities(week.input, date)[0] } : { items: [], main: undefined }),
    [week, date],
  );
  const tint = main ? colors[main.color] : theme.textTertiary;
  const day = fromDateKey(date);

  return (
    <View style={[styles.card, { backgroundColor: theme.card }]}>
      <View style={styles.cardHead}>
        <AppText variant="title3" weight="700" style={styles.flex} numberOfLines={1}>
          {`${NAMES[day.getDay()]} ${day.getDate()}`}
        </AppText>
        {main ? (
          <AppText variant="caption" weight="700" numeric numberOfLines={1} style={[styles.cardTag, { color: tint }]}>
            {[main.label.toUpperCase(), main.time].filter(Boolean).join(' · ')}
          </AppText>
        ) : null}
      </View>
      {items.length === 0 ? (
        <AppText tone="textSecondary" style={styles.empty}>
          {ready ? 'Niente in programma.' : ' '}
        </AppText>
      ) : (
        items.map((item, k) => {
          const color = item.color === 'gray' ? theme.textSecondary : colors[item.color];
          return (
            <Pressable
              key={item.key}
              onPress={() => {
                const open = item.open;
                const supplement = open.kind === 'supplement' ? week?.data.supplements.find((x) => x.id === open.id) : undefined;
                if (supplement) supplementSeed.set(supplement);
                onOpen(item);
              }}
              accessibilityRole="button"
              accessibilityLabel={[item.time, item.title, item.detail].filter(Boolean).join(', ')}
              style={({ pressed }) => [styles.row, k > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.separator }, pressed && styles.pressed]}>
              <View style={[styles.badge, { backgroundColor: color }]}>
                <Icon name={item.symbol as SFSymbol} size={13} color="#FFFFFF" />
              </View>
              <AppText variant="footnote" tone="textSecondary" numeric style={styles.time}>
                {item.time ?? '—'}
              </AppText>
              <View style={styles.flex}>
                <AppText variant="subhead" weight="600" numberOfLines={1}>
                  {item.title}
                </AppText>
                {item.detail ? (
                  <AppText variant="caption" tone="textSecondary" numberOfLines={1}>
                    {item.detail}
                  </AppText>
                ) : null}
              </View>
            </Pressable>
          );
        })
      )}
      {week ? Array.from({ length: Math.max(0, Math.max(rows, week.rows) - Math.max(1, items.length)) }, (_, k) => <View key={k} style={styles.row} />) : null}
    </View>
  );
});

/** The list under the days: what each part of the plan holds this week. */
const PlanParts = memo(function PlanParts({ today }: { today: DateKey }) {
  const router = useRouter();
  const theme = useTheme();
  const plan = usePlanWeek(weekOf(today)[0]);
  const { data: review } = useLiveQuery('plan-review', (database) => getSetting(database, 'planReviewOn'), ['settings']);
  const activitiesLine = useMemo(() => {
    if (!plan) return '';
    const counts = new Map<number, number>();
    for (const date of weekOf(today)) for (const a of dayActivities(plan.input, date)) counts.set(a.typeId, (counts.get(a.typeId) ?? 0) + 1);
    return [...counts.entries()].map(([id, n]) => `${plan.data.calendar.types.find((t) => t.id === id)?.name ?? 'Attività'} ${n}`).join(' · ');
  }, [plan, today]);
  const supplements = plan?.data.supplements;
  const moments = useMemo(() => (supplements ? supplementMoments(supplements) : []), [supplements]);
  const weighIn = plan?.data.weighIn;
  const work = plan?.data.work;

  return (
    <>
      <ListGroup style={styles.list}>
        <Row
          icon={<ActivityBadge symbol="figure.run" color="green" size={30} />}
          title="Attività"
          subtitle={plan ? activitiesLine || 'Nessuna questa settimana' : null}
          onPress={() => router.push('/calendar/activity-types')}
        />
        <Row
          icon={<ActivityBadge symbol="pills.fill" color="purple" size={30} />}
          title="Integratori"
          subtitle={supplements ? [String(supplements.length), moments.map((m) => m.moment.toLowerCase()).join(', ')].filter(Boolean).join(' · ') : null}
          onPress={() => router.push('/calendar/supplements')}
        />
        <Row
          icon={<ActivityBadge symbol="scalemass.fill" color="teal" size={30} />}
          title="Pesata"
          subtitle={weighIn ? (weighIn.enabled ? `${weighIn.schedule === 'daily' ? 'Ogni giorno' : formatWeekdays(weighIn.weekdays)} · ${weighIn.time}` : 'Spenta') : null}
          onPress={() => router.push('/calendar/weigh-in')}
        />
        <Row
          icon={
            <View style={[styles.square, { backgroundColor: theme.textTertiary }]}>
              <Icon name="briefcase.fill" size={17} color="#FFFFFF" />
            </View>
          }
          title="Lavoro"
          subtitle={work ? (work.enabled ? `${workDays(work.weekdays)} · ${work.from}–${work.to}` : 'Spento') : null}
          onPress={() => router.push('/calendar/work')}
        />
        <Row icon={<ActivityBadge symbol="bell.fill" color="red" size={30} />} title="Promemoria" subtitle="Le notifiche del piano" onPress={() => router.push('/calendar/reminders')} />
      </ListGroup>
      {review ? <SectionFooter>{review <= today ? 'È ora di rivedere il piano.' : `Il ${formatShortDate(review)} ti chiedo di rivederlo.`}</SectionFooter> : null}
    </>
  );
});

/** "Lun–Ven" for the usual working week, the days otherwise. */
function workDays(weekdays: readonly number[]): string {
  const sorted = [...weekdays].sort().join(',');
  return sorted === '1,2,3,4,5' ? 'Lun–Ven' : formatWeekdays(weekdays);
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.6 },
  card: { padding: Spacing.lg, paddingBottom: Spacing.sm, gap: 2, borderRadius: Radius.lg, borderCurve: 'continuous' },
  cardHead: { flexDirection: 'row', alignItems: 'baseline', gap: Spacing.sm, marginBottom: Spacing.xs },
  cardTag: { maxWidth: '55%' },
  empty: { height: ROW, lineHeight: ROW },
  // A fixed height, so a day of fewer rows can be made as tall as the longest.
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, height: ROW },
  badge: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  time: { width: 40 },
  list: { marginTop: Spacing.xl },
  square: { width: 30, height: 30, borderRadius: 8.4, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center' },
});
