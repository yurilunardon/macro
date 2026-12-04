import { Stack, useRouter } from 'expo-router';
import type { SFSymbol } from 'expo-symbols';
import { useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

import { ActivityBadge } from '@/components/activity-badge';
import { AppText } from '@/components/app-text';
import { ListGroup, Row, SectionFooter } from '@/components/card';
import { GlowCard } from '@/components/glow-card';
import { Icon } from '@/components/icon';
import { ScreenScroll } from '@/components/screen';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { getCalendar } from '@/db/calendar';
import { useLiveQuery } from '@/db/live';
import { getWeighInPlan, getWorkHours } from '@/db/plan';
import { getSetting } from '@/db/settings';
import { getSupplements } from '@/db/supplements';
import { useActivityColors } from '@/hooks/use-activity-colors';
import { useTheme } from '@/hooks/use-theme';
import { useToday } from '@/hooks/use-today';
import { formatWeekdays } from '@/lib/calendar';
import { formatShortDate, fromDateKey, weekOf } from '@/lib/dates';
import { dayActivities, dayAgenda, supplementMoments, type AgendaItem, type PlanWeekInput } from '@/lib/plan-week';
import { haptics } from '@/services/haptics';

const LETTERS = ['L', 'M', 'M', 'G', 'V', 'S', 'D'];
const NAMES = ['Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato', 'Domenica'];
/** How much of the next day's card shows at the right, so it is plain the cards slide. */
const PEEK = 36;
const GAP = 10;

/**
 * The plan behind the calendar (round 29 E): this week's days as in Alimentazione, and under them
 * the card of the day with all of it in order of time, the same row for every thing; the cards
 * slide sideways. Below, one list for each part of the plan.
 */
export default function PlanScreen() {
  const router = useRouter();
  const theme = useTheme();
  const colors = useActivityColors();
  const today = useToday();
  const { width } = useWindowDimensions();
  const week = weekOf(today);
  const { data } = useLiveQuery(
    `plan:${week[0]}`,
    async (database) => {
      const [calendar, supplements, weighIn, work, review] = await Promise.all([
        getCalendar(database, week[0], week[6]),
        getSupplements(database),
        getWeighInPlan(database),
        getWorkHours(database),
        getSetting(database, 'planReviewOn'),
      ]);
      return { calendar, supplements, weighIn, work, review };
    },
    ['calendar', 'settings', 'training'],
  );
  const input: PlanWeekInput | null = data
    ? { types: data.calendar.types, plans: data.calendar.plans, records: data.calendar.records, dayNames: data.calendar.dayNames, weighIn: data.weighIn, work: data.work, supplements: data.supplements }
    : null;

  // The cards: as wide as the content less a strip of the next one.
  const page = Math.min(width, MaxContentWidth);
  const card = page - Spacing.lg * 2 - PEEK;
  const step = card + GAP;
  const todayIndex = Math.max(0, week.indexOf(today));
  const [index, setIndex] = useState(todayIndex);
  const pager = useRef<ComponentRef<typeof ScrollView>>(null);
  // Opened on today's card: once the cards are there, as the first offset is not kept everywhere.
  const placed = useRef(false);
  const place = () => {
    if (placed.current || todayIndex === 0) return;
    placed.current = true;
    pager.current?.scrollTo({ x: todayIndex * step, animated: false });
  };
  const pick = (i: number) => {
    haptics.selection();
    setIndex(i);
    pager.current?.scrollTo({ x: i * step, animated: true });
  };
  const onSettle = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    // The last card cannot reach the left edge: at the end of the row it is the one shown.
    const atEnd = contentOffset.x >= contentSize.width - layoutMeasurement.width - 2;
    const next = atEnd ? 6 : Math.max(0, Math.min(6, Math.round(contentOffset.x / step)));
    if (next !== index) {
      haptics.selection();
      setIndex(next);
    }
  };

  const open = (item: AgendaItem) => {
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
  };

  // The list below: what each part of the plan holds this week.
  const typeCounts = new Map<number, number>();
  if (input) for (const date of week) for (const a of dayActivities(input, date)) typeCounts.set(a.typeId, (typeCounts.get(a.typeId) ?? 0) + 1);
  const activitiesLine = [...typeCounts.entries()].map(([id, n]) => `${data?.calendar.types.find((t) => t.id === id)?.name ?? 'Attività'} ${n}`).join(' · ');
  const moments = data ? supplementMoments(data.supplements) : [];
  const weighIn = data?.weighIn;
  const work = data?.work;

  return (
    <ScreenScroll>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Menu icon="plus" accessibilityLabel="Aggiungi">
          <Stack.Toolbar.MenuAction icon="figure.run" onPress={() => router.push({ pathname: '/activity', params: { date: week[index] } })}>
            Attività
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction icon="pills.fill" onPress={() => router.push('/supplement')}>
            Integratore
          </Stack.Toolbar.MenuAction>
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>

      <AppText variant="title3" weight="700">
        La tua settimana
      </AppText>
      <View style={styles.days}>
        {week.map((date, i) => {
          const on = i === index;
          const first = input ? dayActivities(input, date)[0] : undefined;
          return (
            <Pressable
              key={date}
              onPress={() => pick(i)}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${NAMES[i]} ${fromDateKey(date).getDate()}`}
              hitSlop={4}
              style={styles.day}>
              <AppText variant="caption" weight="700" tone={date === today ? 'accent' : 'textSecondary'}>
                {LETTERS[i]}
              </AppText>
              <View style={[styles.dayCircle, on && { backgroundColor: theme.text }]}>
                <AppText weight="700" numeric style={{ color: on ? theme.background : date < today ? theme.textTertiary : theme.text }}>
                  {String(fromDateKey(date).getDate())}
                </AppText>
              </View>
              <View style={[styles.dot, { backgroundColor: first ? colors[first.color] : 'transparent' }]} />
            </Pressable>
          );
        })}
      </View>

      <ScrollView
        ref={pager}
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={step}
        decelerationRate="fast"
        disableIntervalMomentum
        contentOffset={{ x: todayIndex * step, y: 0 }}
        onMomentumScrollEnd={onSettle}
        onContentSizeChange={place}
        style={[styles.pager, { width: page }]}
        contentContainerStyle={styles.pagerContent}>
        {week.map((date, i) => {
          const items = input ? dayAgenda(input, date) : [];
          const main = input ? dayActivities(input, date)[0] : undefined;
          const tint = main ? colors[main.color] : theme.textTertiary;
          return (
            <GlowCard key={date} color={tint} style={[styles.card, { width: card }, date < today && styles.past]}>
              <View style={styles.cardHead}>
                <AppText variant="title3" weight="700" style={styles.flex} numberOfLines={1}>
                  {`${NAMES[i]} ${fromDateKey(date).getDate()}`}
                </AppText>
                {main ? (
                  <AppText variant="caption" weight="700" numeric numberOfLines={1} style={[styles.cardTag, { color: tint }]}>
                    {[main.label.toUpperCase(), main.time].filter(Boolean).join(' · ')}
                  </AppText>
                ) : null}
              </View>
              {items.length === 0 ? (
                <AppText tone="textSecondary">{input ? 'Niente in programma.' : ''}</AppText>
              ) : (
                items.map((item, k) => {
                  const color = item.color === 'gray' ? theme.textSecondary : colors[item.color];
                  return (
                    <Pressable
                      key={item.key}
                      onPress={() => open(item)}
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
            </GlowCard>
          );
        })}
      </ScrollView>

      <ListGroup style={styles.list}>
        <Row
          icon={<ActivityBadge symbol="figure.run" color="green" size={30} />}
          title="Attività"
          subtitle={activitiesLine || 'Nessuna questa settimana'}
          onPress={() => router.push('/calendar/activity-types')}
        />
        <Row
          icon={<ActivityBadge symbol="pills.fill" color="purple" size={30} />}
          title="Integratori"
          subtitle={data ? [String(data.supplements.length), moments.map((m) => m.moment.toLowerCase()).join(', ')].filter(Boolean).join(' · ') : null}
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
      {data?.review ? (
        <SectionFooter>{data.review <= today ? 'È ora di rivedere il piano.' : `Il ${formatShortDate(data.review)} ti chiedo di rivederlo.`}</SectionFooter>
      ) : null}
    </ScreenScroll>
  );
}

/** "Lun–Ven" for the usual working week, the days otherwise. */
function workDays(weekdays: readonly number[]): string {
  const sorted = [...weekdays].sort().join(',');
  return sorted === '1,2,3,4,5' ? 'Lun–Ven' : formatWeekdays(weekdays);
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.6 },
  days: { flexDirection: 'row', justifyContent: 'space-between', marginTop: Spacing.md },
  day: { alignItems: 'center', gap: 4 },
  dayCircle: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 5, height: 5, borderRadius: 3 },
  // Out to the screen's edges, the first card in line with the content.
  pager: { marginHorizontal: -Spacing.lg, marginTop: Spacing.md },
  pagerContent: { paddingHorizontal: Spacing.lg, gap: GAP },
  card: { padding: Spacing.lg, paddingBottom: Spacing.sm, gap: 2 },
  past: { opacity: 0.6 },
  cardHead: { flexDirection: 'row', alignItems: 'baseline', gap: Spacing.sm, marginBottom: Spacing.xs },
  cardTag: { maxWidth: '55%' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 46, paddingVertical: 5 },
  badge: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  time: { width: 40 },
  list: { marginTop: Spacing.xl },
  square: { width: 30, height: 30, borderRadius: 8.4, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center' },
});
