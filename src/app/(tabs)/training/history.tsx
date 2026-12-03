import { Link, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { ActivityIndicator, Pressable, StyleSheet, View, type PressableProps } from 'react-native';

import { AppText } from '@/components/app-text';
import { openCoach } from '@/components/coach-cards';
import { Icon } from '@/components/icon';
import { DayBadge, useDayColor } from '@/components/day-badge';
import { confirmDestructive } from '@/components/prompt';
import { ScreenScroll } from '@/components/screen';
import { SwipeToDelete } from '@/components/swipe-to-delete';
import { Radius, Spacing } from '@/constants/theme';
import { useLiveQuery } from '@/db/live';
import { deleteWorkout, getWorkoutHistory, type WorkoutSummary } from '@/db/workouts';
import { useTheme } from '@/hooks/use-theme';
import { formatLongDate, formatWeekdayName, fromDateKey } from '@/lib/dates';
import { countLabel } from '@/lib/format';
import { formatRestGap, historyLine, PAUSE_DAYS, type HistoryItem, type RestGap } from '@/lib/history';
import { formatWorkoutLength } from '@/lib/training';
import { groupByMonth } from '@/lib/weights';

/** Every finished workout, newest first, by month, with the days of rest between them named. */
export default function HistoryScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  const confirm = () =>
    confirmDestructive({
      title: 'Eliminare l’allenamento?',
      message: 'Sparisce dallo storico e dai record.',
      action: 'Elimina allenamento',
    });
  const { data } = useLiveQuery('workout-history', (database) => getWorkoutHistory(database), ['training']);

  if (!data) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }
  const months = byMonth(historyLine(data));

  return (
    <ScreenScroll>
      {months.length === 0 ? (
        <AppText tone="textSecondary" align="center" style={styles.empty}>
          Nessun allenamento.
        </AppText>
      ) : null}
      {months.map((month) => (
        <View key={month.title}>
          <View style={styles.month}>
            <AppText variant="title3" weight="700" style={styles.flex}>
              {month.title}
            </AppText>
            <AppText variant="footnote" tone="textSecondary" numeric>
              {countLabel(month.items.filter((i) => i.kind === 'workout').length, 'allenamento', 'allenamenti')}
            </AppText>
          </View>
          <View style={styles.line}>
            {month.items.map((item) =>
              item.kind === 'rest' ? (
                <RestRow key={`rest-${item.gap.from}`} gap={item.gap} />
              ) : (
                <SwipeToDelete key={item.workout.id} confirm={confirm} onDelete={() => void deleteWorkout(db, item.workout.id)}>
                  {/* Relative, so from the calendar's stack it stays there. */}
                  <Link href={{ pathname: './session', params: { id: item.workout.id } }} asChild>
                    <Link.Trigger>
                      <WorkoutRow workout={item.workout} />
                    </Link.Trigger>
                    <Link.Menu>
                      <Link.MenuAction
                        icon="sparkles"
                        onPress={() => openCoach(router, { about: `${item.workout.name} di ${formatLongDate(item.workout.date).toLowerCase()}`, workout: item.workout.id })}>
                        Chiedi a Gemini
                      </Link.MenuAction>
                      <Link.MenuAction icon="trash" destructive onPress={() => void confirm().then((ok) => { if (ok) void deleteWorkout(db, item.workout.id); })}>
                        Elimina
                      </Link.MenuAction>
                    </Link.Menu>
                  </Link>
                </SwipeToDelete>
              ),
            )}
          </View>
        </View>
      ))}
    </ScreenScroll>
  );
}

/**
 * Months of the history, each with its workouts and the days without training between them. A
 * gap that runs into the month before stays in the month of the workout after it.
 */
function byMonth(items: HistoryItem<WorkoutSummary>[]): { title: string; items: HistoryItem<WorkoutSummary>[] }[] {
  const months: { key: string; title: string; items: HistoryItem<WorkoutSummary>[] }[] = [];
  for (const item of items) {
    const last = months[months.length - 1];
    if (item.kind === 'rest') {
      last?.items.push(item);
      continue;
    }
    const key = item.workout.date.slice(0, 7);
    if (last && last.key === key) last.items.push(item);
    else months.push({ key, title: groupByMonth([item.workout])[0].title, items: [item] });
  }
  return months;
}

/**
 * A workout: the day on the left as in the Calendar, "VEN" over "27" in the colour of the day, then
 * a card with the day's symbol, its name, how long it took, the sets and the records.
 */
function WorkoutRow({ workout, ...press }: { workout: WorkoutSummary } & Omit<PressableProps, 'style' | 'children'>) {
  const theme = useTheme();
  const color = useDayColor(workout.icon);
  const seconds = (Date.parse(workout.endedAt) - Date.parse(workout.startedAt)) / 1000;
  const weekday = formatWeekdayName(workout.date).slice(0, 3).toUpperCase();
  const details = [
    Number.isFinite(seconds) && seconds > 0 ? formatWorkoutLength(seconds) : null,
    workout.workSets > 0 ? countLabel(workout.workSets, 'serie', 'serie') : null,
  ].filter(Boolean).join(' · ');
  // The look pressed goes inside: Link's Slot drops a style given as a function.
  return (
    <Pressable {...press} accessibilityRole="button" accessibilityLabel={`${workout.name}, ${formatLongDate(workout.date)}${workout.records > 0 ? `, ${countLabel(workout.records, 'record', 'record')}` : ''}`}>
      {({ pressed }) => (
        <View style={[styles.row, { backgroundColor: theme.background }, pressed && { opacity: 0.7 }]}>
          <View style={styles.date} accessible={false}>
            <AppText variant="caption" weight="700" style={{ color }}>
              {weekday}
            </AppText>
            <AppText variant="title2" weight="700" numeric style={styles.dayNumber}>
              {String(fromDateKey(workout.date).getDate())}
            </AppText>
          </View>
          <View style={[styles.card, { backgroundColor: theme.card }]}>
            <DayBadge icon={workout.icon} size={36} />
            <View style={styles.flex}>
              <AppText variant="headline" numberOfLines={1}>
                {workout.name}
              </AppText>
              <View style={styles.details}>
                <AppText variant="footnote" tone="textSecondary" numeric numberOfLines={1} style={styles.shrink}>
                  {details}
                </AppText>
                {workout.records > 0 ? (
                  <View style={styles.records}>
                    {details ? (
                      <AppText variant="footnote" tone="textSecondary">
                        ·
                      </AppText>
                    ) : null}
                    <Icon name="trophy.fill" size={11} color={theme.ringCloser} />
                    <AppText variant="footnote" weight="600" numeric style={{ color: theme.ringCloser }}>
                      {String(workout.records)}
                    </AppText>
                  </View>
                ) : null}
              </View>
            </View>
            <Icon name="chevron.right" size={13} tone="textTertiary" weight="semibold" />
          </View>
        </View>
      )}
    </Pressable>
  );
}

/** The days between two workouts, named: a thin line under the dates and what they were. */
function RestRow({ gap }: { gap: RestGap }) {
  const theme = useTheme();
  const pause = gap.days >= PAUSE_DAYS;
  return (
    <View style={styles.rest}>
      <View style={styles.date}>
        <View style={[styles.restLine, { backgroundColor: theme.separator }, pause && styles.restLinePause]} />
      </View>
      <AppText variant="footnote" tone="textSecondary" style={styles.flex}>
        {formatRestGap(gap)}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  shrink: { flexShrink: 1 },
  month: { flexDirection: 'row', alignItems: 'baseline', gap: Spacing.sm, paddingHorizontal: Spacing.lg + Spacing.xs, paddingTop: Spacing.xl, paddingBottom: Spacing.sm },
  line: { paddingHorizontal: Spacing.lg, gap: Spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  date: { width: 38, alignItems: 'center' },
  dayNumber: { marginTop: -2 },
  details: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  records: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  card: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    borderRadius: Radius.lg,
    borderCurve: 'continuous',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.md,
  },
  rest: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, minHeight: 28 },
  restLine: { width: 2, height: 22, borderRadius: 1 },
  restLinePause: { height: 34 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  empty: { paddingTop: Spacing.xxl, paddingHorizontal: Spacing.lg },
});
