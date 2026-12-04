import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import type { SFSymbol } from 'expo-symbols';
import { useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

import { AppText } from '@/components/app-text';
import { Icon } from '@/components/icon';
import { ScreenScroll } from '@/components/screen';
import { MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { getCalendar } from '@/db/calendar';
import { useLiveQuery } from '@/db/live';
import { getWeighInPlan, getWorkHours } from '@/db/plan';
import { getSupplements } from '@/db/supplements';
import { useActivityColors } from '@/hooks/use-activity-colors';
import { useTheme } from '@/hooks/use-theme';
import { useToday } from '@/hooks/use-today';
import { WEEKDAYS_FROM_MONDAY } from '@/lib/calendar';
import { addDays, weekdayOf, type DateKey } from '@/lib/dates';
import { dayActivities, dayAgenda, type AgendaItem, type PlanWeekInput } from '@/lib/plan-week';
import { haptics } from '@/services/haptics';

const LETTERS = ['D', 'L', 'M', 'M', 'G', 'V', 'S'];
const NAMES = ['Domenica', 'Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato'];

/**
 * One day of the plan (round 28 C): its name large, the days of the week below as in
 * Alimentazione with the dot of the day's activity, then the day in order of time, every thing
 * on the same row (circle, time, name, detail). The days slide under the finger.
 */
export default function PlanDayScreen() {
  const router = useRouter();
  const theme = useTheme();
  const colors = useActivityColors();
  const today = useToday();
  const { width } = useWindowDimensions();
  const params = useLocalSearchParams<{ weekday?: string }>();
  const [weekday, setWeekday] = useState(() => {
    const given = Number(params.weekday);
    return Number.isInteger(given) && given >= 0 && given <= 6 ? given : weekdayOf(today);
  });
  const dateOf = (day: number): DateKey => addDays(today, (day - weekdayOf(today) + 7) % 7);
  const { data } = useLiveQuery(
    `plan-day:${today}`,
    async (database) => {
      const [calendar, supplements, weighIn, work] = await Promise.all([
        getCalendar(database, today, addDays(today, 6)),
        getSupplements(database),
        getWeighInPlan(database),
        getWorkHours(database),
      ]);
      return { calendar, supplements, weighIn, work };
    },
    ['calendar', 'settings', 'training'],
  );
  const input: PlanWeekInput | null = data
    ? { types: data.calendar.types, plans: data.calendar.plans, records: data.calendar.records, dayNames: data.calendar.dayNames, weighIn: data.weighIn, work: data.work, supplements: data.supplements }
    : null;

  // The pages are as wide as the screen's content, the gutters left inside each page.
  const page = Math.min(width, MaxContentWidth);
  const pager = useRef<ComponentRef<typeof ScrollView>>(null);
  const indexOf = (day: number) => WEEKDAYS_FROM_MONDAY.indexOf(day);
  const pick = (day: number) => {
    haptics.selection();
    setWeekday(day);
    pager.current?.scrollTo({ x: indexOf(day) * page, animated: true });
  };
  const onSettle = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const index = Math.round(e.nativeEvent.contentOffset.x / page);
    const day = WEEKDAYS_FROM_MONDAY[Math.max(0, Math.min(6, index))];
    if (day !== weekday) {
      haptics.selection();
      setWeekday(day);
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

  return (
    <ScreenScroll>
      <Stack.Screen options={{ title: '' }} />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Menu icon="plus" accessibilityLabel="Aggiungi">
          <Stack.Toolbar.MenuAction icon="figure.run" onPress={() => router.push({ pathname: '/activity', params: { date: dateOf(weekday) } })}>
            Attività
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction icon="pills.fill" onPress={() => router.push('/supplement')}>
            Integratore
          </Stack.Toolbar.MenuAction>
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>

      <AppText variant="title" accessibilityRole="header">
        {NAMES[weekday]}
      </AppText>
      <View style={styles.days}>
        {WEEKDAYS_FROM_MONDAY.map((day) => {
          const on = day === weekday;
          const first = input ? dayActivities(input, dateOf(day))[0] : undefined;
          return (
            <Pressable
              key={day}
              onPress={() => pick(day)}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={NAMES[day]}
              hitSlop={4}
              style={styles.day}>
              <View style={[styles.dayCircle, on && { backgroundColor: theme.text }]}>
                <AppText weight="700" style={{ color: on ? theme.background : dateOf(day) === today ? theme.accent : theme.text }}>
                  {LETTERS[day]}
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
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        contentOffset={{ x: indexOf(weekday) * page, y: 0 }}
        onMomentumScrollEnd={onSettle}
        style={[styles.pager, { width: page }]}>
        {WEEKDAYS_FROM_MONDAY.map((day) => {
          const items = input ? dayAgenda(input, dateOf(day)) : [];
          return (
            <View key={day} style={[styles.page, { width: page }]}>
              {items.length === 0 ? (
                <AppText tone="textSecondary">{input ? 'Niente in programma.' : ''}</AppText>
              ) : (
                <View style={[styles.card, { backgroundColor: theme.card }]}>
                  {items.map((item, index) => {
                    const color = item.color === 'gray' ? theme.textSecondary : colors[item.color];
                    return (
                      <Pressable
                        key={item.key}
                        onPress={() => open(item)}
                        accessibilityRole="button"
                        accessibilityLabel={[item.time, item.title, item.detail].filter(Boolean).join(', ')}
                        style={({ pressed }) => [styles.row, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.separator }, pressed && { backgroundColor: theme.cardPressed }]}>
                        <View style={[styles.badge, { backgroundColor: color }]}>
                          <Icon name={item.symbol as SFSymbol} size={15} color="#FFFFFF" />
                        </View>
                        <AppText variant="subhead" tone="textSecondary" numeric style={styles.time}>
                          {item.time ?? '—'}
                        </AppText>
                        <View style={styles.flex}>
                          <AppText weight="600" numberOfLines={1}>
                            {item.title}
                          </AppText>
                          {item.detail ? (
                            <AppText variant="footnote" tone="textSecondary" numberOfLines={1}>
                              {item.detail}
                            </AppText>
                          ) : null}
                        </View>
                        <Icon name="chevron.right" size={13} tone="textTertiary" />
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </View>
          );
        })}
      </ScrollView>
    </ScreenScroll>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  days: { flexDirection: 'row', justifyContent: 'space-between', marginTop: Spacing.md },
  day: { alignItems: 'center', gap: 4 },
  dayCircle: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 5, height: 5, borderRadius: 3 },
  // Out to the screen's edges: each page keeps the gutters inside.
  pager: { marginHorizontal: -Spacing.lg, marginTop: Spacing.lg },
  page: { paddingHorizontal: Spacing.lg },
  card: { borderRadius: Radius.lg, borderCurve: 'continuous', overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingHorizontal: Spacing.lg, minHeight: 56, paddingVertical: Spacing.sm },
  badge: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  time: { width: 44 },
});
