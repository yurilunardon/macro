import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import type { SFSymbol } from 'expo-symbols';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Icon } from '@/components/icon';
import { ScreenScroll } from '@/components/screen';
import { Radius, Spacing } from '@/constants/theme';
import { getCalendar } from '@/db/calendar';
import { useLiveQuery } from '@/db/live';
import { getWeighInPlan, getWorkHours } from '@/db/plan';
import { getSupplements } from '@/db/supplements';
import { useActivityColors } from '@/hooks/use-activity-colors';
import { useTheme } from '@/hooks/use-theme';
import { useToday } from '@/hooks/use-today';
import { WEEKDAYS_FROM_MONDAY } from '@/lib/calendar';
import { addDays, weekdayOf, type DateKey } from '@/lib/dates';
import { dayAgenda, type AgendaItem } from '@/lib/plan-week';
import { haptics } from '@/services/haptics';

const LETTERS = ['D', 'L', 'M', 'M', 'G', 'V', 'S'];
const NAMES = ['La domenica', 'Il lunedì', 'Il martedì', 'Il mercoledì', 'Il giovedì', 'Il venerdì', 'Il sabato'];

/**
 * One day of the plan as an agenda (round 27 B): the weekdays on top to pick from, then the day
 * in order of time — weigh-in, supplements, work, activities. A row opens where it is set.
 */
export default function PlanDayScreen() {
  const router = useRouter();
  const theme = useTheme();
  const colors = useActivityColors();
  const today = useToday();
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
  const items = data
    ? dayAgenda(
        { types: data.calendar.types, plans: data.calendar.plans, records: data.calendar.records, dayNames: data.calendar.dayNames, weighIn: data.weighIn, work: data.work, supplements: data.supplements },
        dateOf(weekday),
      )
    : [];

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
      <View style={styles.days}>
        {WEEKDAYS_FROM_MONDAY.map((day) => {
          const on = day === weekday;
          return (
            <Pressable
              key={day}
              onPress={() => {
                haptics.selection();
                setWeekday(day);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={NAMES[day]}
              hitSlop={4}
              style={[styles.dayButton, on && { backgroundColor: theme.text }]}>
              <AppText weight={on ? '700' : '600'} style={{ color: on ? theme.background : theme.textSecondary }}>
                {LETTERS[day]}
              </AppText>
            </Pressable>
          );
        })}
      </View>
      <AppText variant="title2" style={styles.title}>
        {NAMES[weekday]}
      </AppText>

      {items.length === 0 ? (
        <AppText tone="textSecondary">Niente in programma.</AppText>
      ) : (
        <View style={[styles.card, { backgroundColor: theme.card }]}>
          {items.map((item, index) => {
            const color = item.color === 'gray' ? theme.textSecondary : colors[item.color];
            return (
              <Pressable
                key={item.key}
                onPress={() => open(item)}
                accessibilityRole="button"
                style={({ pressed }) => [styles.row, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.separator }, pressed && { backgroundColor: theme.cardPressed }]}>
                <AppText variant="subhead" tone="textSecondary" numeric style={styles.time}>
                  {item.time ?? '—'}
                </AppText>
                <View style={[styles.stripe, { backgroundColor: color }]} />
                <Icon name={item.symbol as SFSymbol} size={17} color={color} />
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

      <View style={styles.adds}>
        <Pressable onPress={() => router.push('/activity-type')} accessibilityRole="button" style={[styles.add, { backgroundColor: `${theme.accent}26` }]}>
          <AppText variant="subhead" weight="700" tone="accent">
            + Attività
          </AppText>
        </Pressable>
        <Pressable onPress={() => router.push('/supplement')} accessibilityRole="button" style={[styles.add, { backgroundColor: `${colors.purple}26` }]}>
          <AppText variant="subhead" weight="700" style={{ color: colors.purple }}>
            + Integratore
          </AppText>
        </Pressable>
      </View>
    </ScreenScroll>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  days: { flexDirection: 'row', justifyContent: 'space-between', marginTop: Spacing.sm },
  dayButton: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  title: { marginTop: Spacing.lg, marginBottom: Spacing.sm },
  card: { borderRadius: Radius.lg, borderCurve: 'continuous', overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingHorizontal: Spacing.lg, minHeight: 56, paddingVertical: Spacing.sm },
  time: { width: 44 },
  stripe: { width: 3, alignSelf: 'stretch', borderRadius: 2 },
  adds: { flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.lg },
  add: { paddingHorizontal: Spacing.md, paddingVertical: 7, borderRadius: 16 },
});
