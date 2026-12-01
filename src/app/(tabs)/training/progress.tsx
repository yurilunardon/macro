import { useState, type ReactNode } from 'react';
import { useRouter } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { AppText } from '@/components/app-text';
import { Icon } from '@/components/icon';
import { ScreenScroll } from '@/components/screen';
import { Segmented } from '@/components/segmented';
import { Radius, Spacing } from '@/constants/theme';
import { useLiveQuery } from '@/db/live';
import { getPeriodRecords, getWorkoutHistory } from '@/db/workouts';
import { useExerciseNames } from '@/hooks/use-exercise-names';
import { useTheme } from '@/hooks/use-theme';
import { useToday } from '@/hooks/use-today';
import { formatWeekdayInitial, monthOf, weekOf, type DateKey } from '@/lib/dates';
import { formatNumber } from '@/lib/format';
import { compareCounts, compareTimes, dayNumber, heatLevel, howOften, monthWeeks, periodRange, restBuckets, setsByDay, timesOf, totalsOf, workoutsBetween, yearWeeks, type Period, type PeriodBucket, type ProgressWorkout } from '@/lib/progress';
import { formatPeriod, shiftPeriod } from '@/lib/report';
import { formatDuration, formatWorkoutLengthShort } from '@/lib/training';
import { haptics } from '@/services/haptics';

const PERIODS = [
  { key: 'week', label: 'Settimana' },
  { key: 'month', label: 'Mese' },
  { key: 'year', label: 'Anno' },
] as const;

const FADE = FadeIn.duration(220);

/**
 * How the training is going, for the week, the month or the year: how many workouts as the big
 * number, then chapters on the page itself, each saying in a line what its numbers mean: how
 * regular it was, how the time went, and the records beaten. The arrows beside the title go to the
 * periods before, as in the Calendar's report. No kilos lifted: the user does not want them.
 */
export default function ProgressScreen() {
  const theme = useTheme();
  const today = useToday();
  const { names } = useExerciseNames();
  const [period, setPeriod] = useState<Period>('month');
  // A day inside the period on screen: today until the arrows go back.
  const [anchor, setAnchor] = useState<DateKey>(today);
  const range = periodRange(period, anchor);
  const isCurrent = range.from <= today && today <= range.to;
  const canGoForward = shiftPeriod(period, anchor, 1) <= today;
  const go = (direction: number) => {
    haptics.selection();
    setAnchor(shiftPeriod(period, anchor, direction));
  };
  const title = isCurrent && period === 'week' ? 'Questa settimana' : formatPeriod(period, anchor);
  const { data: history } = useLiveQuery('progress-history', (database) => getWorkoutHistory(database), ['training']);
  const { data: records } = useLiveQuery(`progress-records:${range.from}:${range.to}`, (database) => getPeriodRecords(database, range.from, range.to), ['training']);

  const workouts = history ?? [];
  const inside = workoutsBetween(workouts, range.from, range.to);
  const totals = totalsOf(inside);
  const compare = compareCounts(totals.count, workoutsBetween(workouts, range.previousFrom, range.previousTo).length, range);
  const before = workoutsBetween(workouts, range.previousFrom, range.previousTo);
  const times = timesOf(inside);
  const timesBefore = timesOf(before);
  const router = useRouter();
  const openDay = (day: DateKey) => {
    haptics.selection();
    router.push({ pathname: '/day-workouts', params: { date: day } });
  };

  return (
    <ScreenScroll>
      <Segmented
        options={PERIODS}
        value={period}
        onChange={(next) => {
          setPeriod(next);
          // The new period around the one on screen: its start, or today while that is the current one.
          setAnchor(isCurrent ? today : range.from);
        }}
      />
      {/* The whole page follows the period: it comes in fresh rather than changing piece by piece. */}
      <Animated.View key={`${period}:${range.from}`} entering={FADE} style={styles.page}>
        <View style={styles.hero}>
          <View style={styles.titleRow}>
            <AppText variant="title" weight="800" numberOfLines={1} style={styles.flex}>
              {title}
            </AppText>
            <Pressable onPress={() => go(-1)} hitSlop={6} accessibilityRole="button" accessibilityLabel="Periodo precedente" style={[styles.arrow, { backgroundColor: theme.card }]}>
              <Icon name="chevron.left" size={16} tone="accent" weight="semibold" />
            </Pressable>
            <Pressable
              onPress={() => go(1)}
              disabled={!canGoForward}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel="Periodo successivo"
              style={[styles.arrow, { backgroundColor: theme.card }, !canGoForward && styles.disabled]}>
              <Icon name="chevron.right" size={16} tone="accent" weight="semibold" />
            </Pressable>
          </View>
          <AppText numeric style={styles.bigNumber}>
            {String(totals.count)}
            <AppText variant="title2" weight="700">{totals.count === 1 ? ' allenamento' : ' allenamenti'}</AppText>
          </AppText>
          {totals.count > 0 ? (
            <AppText variant="subhead" tone="textSecondary" numeric>
              {`${formatWorkoutLengthShort(totals.seconds)} in palestra · ${totals.sets} serie`}
            </AppText>
          ) : null}
          {compare ? (
            <View style={[styles.compare, { backgroundColor: compare.trend === 'up' ? theme.accentSoft : theme.card }]}>
              {compare.trend !== 'same' ? <Icon name={compare.trend === 'up' ? 'arrow.up' : 'arrow.down'} size={12} weight="bold" tone={compare.trend === 'up' ? 'accent' : 'textSecondary'} /> : null}
              <AppText variant="subhead" weight="700" tone={compare.trend === 'up' ? 'accent' : 'textSecondary'}>
                {compare.text}
              </AppText>
            </View>
          ) : null}
        </View>

        <Chapter title="Costanza" line={totals.count > 0 ? `${howOften(period, totals.count, range.from, range.to, today)} · tocca un giorno` : howOften(period, totals.count, range.from, range.to, today)}>
          {period === 'year' ? <YearGrid workouts={inside} year={Number(range.from.slice(0, 4))} today={today} onOpen={openDay} /> : <DayGrid period={period} from={range.from} workouts={inside} today={today} onOpen={openDay} />}
          <Legend />
        </Chapter>

        {times.workout !== null ? (
          <Chapter title="Tempi" line="In media, in questo periodo">
            <View>
              <TimeRow label="Un allenamento" value={formatWorkoutLengthShort(times.workout)} change={compareTimes(times.workout, timesBefore.workout, range)} />
              {times.between !== null ? <TimeRow divided label="Tra una serie e l’altra" value={formatDuration(times.between)} change={compareTimes(times.between, timesBefore.between, range)} /> : null}
              {times.work !== null ? <TimeRow divided label="Una serie" value={formatDuration(times.work)} change={compareTimes(times.work, timesBefore.work, range)} /> : null}
            </View>
            {times.between !== null ? (
              <View style={styles.timeChart}>
                <AppText variant="footnote" tone="textSecondary">
                  Tra una serie e l’altra
                </AppText>
                <BarChart buckets={restBuckets(period, inside, range)} format={formatDuration} />
              </View>
            ) : null}
          </Chapter>
        ) : null}

        {records && records.length > 0 ? (
          <Chapter title="Record" line={records.length === 1 ? '1 esercizio più forte di sempre' : `${records.length} esercizi più forti di sempre`}>
            {records.map((r) => (
              <View key={r.exercise.id} style={styles.record}>
                <AppText numberOfLines={1} style={styles.flex}>
                  {names(r.exercise).title}
                </AppText>
                <AppText weight="600" numeric style={{ color: theme.ringCloser }}>
                  {`+${formatNumber(r.gain, 1)} kg`}
                </AppText>
              </View>
            ))}
          </Chapter>
        ) : null}
      </Animated.View>
    </ScreenScroll>
  );
}

/** A part of the page, in a card of its own: its title, a line saying what its numbers mean, and the numbers. */
function Chapter({ title, line, children }: { title: string; line: string; children: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={[styles.chapter, { backgroundColor: theme.card }]}>
      <View>
        <AppText variant="title3" weight="700">
          {title}
        </AppText>
        <AppText variant="subhead" tone="textSecondary" numeric>
          {line}
        </AppText>
      </View>
      {children}
    </View>
  );
}

/** A time of the period, with how it compares with the one before. */
function TimeRow({ label, value, change, divided = false }: { label: string; value: string; change: string | null; divided?: boolean }) {
  const theme = useTheme();
  return (
    <View style={[styles.timeRow, divided && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.separator }]}>
      <View style={styles.flex}>
        <AppText variant="subhead" tone="textSecondary">
          {label}
        </AppText>
        {change ? (
          <AppText variant="footnote" tone="textSecondary" numeric>
            {change}
          </AppText>
        ) : null}
      </View>
      <AppText variant="title3" numeric numberOfLines={1}>
        {value}
      </AppText>
    </View>
  );
}

/** The green of a square: the track with no workout, then four steps of the accent, as on GitHub. */
function useHeat(): (level: number) => string {
  const theme = useTheme();
  const alpha = ['', '4D', '80', 'BF', ''];
  return (level) => (level === 0 ? theme.fill : level === 4 ? theme.accent : `${theme.accent}${alpha[level]}`);
}

/**
 * The days of the week or the month as squares, greener the more sets that day, today ringed.
 * A day with a workout opens it.
 */
function DayGrid({ period, from, workouts, today, onOpen }: { period: 'week' | 'month'; from: DateKey; workouts: readonly ProgressWorkout[]; today: DateKey; onOpen: (day: DateKey) => void }) {
  const theme = useTheme();
  const heat = useHeat();
  const sets = setsByDay(workouts);
  const weeks = period === 'week' ? [weekOf(from)] : monthWeeks(monthOf(from));
  return (
    <View style={styles.weeks}>
      <View style={styles.week}>
        {weekOf(today).map((day) => (
          <AppText key={day} variant="caption" weight="600" tone="textSecondary" align="center" style={styles.dayCell}>
            {formatWeekdayInitial(day)}
          </AppText>
        ))}
      </View>
      {weeks.map((week, row) => (
        <View key={row} style={styles.week}>
          {week.map((day, column) => {
            if (day === null) return <View key={column} style={styles.dayCell} />;
            const level = heatLevel(sets.get(day) ?? 0);
            const strong = level >= 3;
            return (
              <Pressable
                key={day}
                disabled={level === 0}
                onPress={() => onOpen(day)}
                accessibilityRole={level > 0 ? 'button' : undefined}
                accessibilityLabel={`${dayNumber(day)}: ${level > 0 ? `${sets.get(day)} serie` : 'nessun allenamento'}`}
                style={({ pressed }) => [
                  styles.dayCell,
                  styles.day,
                  { backgroundColor: heat(level) },
                  day === today && { borderColor: theme.accent, borderWidth: 2 },
                  pressed && styles.pressed,
                ]}>
                <AppText variant="caption" weight="600" numeric style={{ color: strong ? theme.onAccent : level > 0 ? theme.text : day > today ? theme.textTertiary : theme.textSecondary }}>
                  {dayNumber(day)}
                </AppText>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const SQUARE = 12;
const SQUARE_GAP = 3;

/**
 * The whole year as on GitHub: a column a week, Monday on top, a square a day, greener the more
 * sets. It scrolls sideways and starts at today's end; a day with a workout opens it.
 */
function YearGrid({ workouts, year, today, onOpen }: { workouts: readonly ProgressWorkout[]; year: number; today: DateKey; onOpen: (day: DateKey) => void }) {
  const theme = useTheme();
  const heat = useHeat();
  const sets = setsByDay(workouts);
  const columns = yearWeeks(year);
  return (
    <View style={styles.year}>
      <View style={styles.yearDays}>
        {weekOf(today).map((day, i) => (
          <AppText key={day} variant="caption" tone="textSecondary" style={styles.yearDay}>
            {i % 2 === 0 ? formatWeekdayInitial(day) : ''}
          </AppText>
        ))}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} ref={(view) => view?.scrollToEnd({ animated: false })}>
        <View>
          <View style={styles.yearMonths}>
            {columns.map((column, i) =>
              column.month ? (
                <AppText key={i} variant="caption" tone="textSecondary" style={[styles.yearMonth, { left: i * (SQUARE + SQUARE_GAP) }]}>
                  {column.month}
                </AppText>
              ) : null,
            )}
          </View>
          <View style={styles.yearColumns}>
            {columns.map((column, i) => (
              <View key={i} style={styles.yearColumn}>
                {column.days.map((day, j) => {
                  if (day === null || day > today) return <View key={j} style={styles.square} />;
                  const level = heatLevel(sets.get(day) ?? 0);
                  return (
                    <Pressable
                      key={day}
                      disabled={level === 0}
                      onPress={() => onOpen(day)}
                      hitSlop={2}
                      accessibilityLabel={`${day}: ${level > 0 ? `${sets.get(day)} serie` : 'nessun allenamento'}`}
                      style={[styles.square, { backgroundColor: heat(level) }, day === today && { borderColor: theme.text, borderWidth: 1 }]}
                    />
                  );
                })}
              </View>
            ))}
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

/** What the greens say: from fewer sets to more. */
function Legend() {
  const heat = useHeat();
  return (
    <View style={styles.legend}>
      <AppText variant="caption" tone="textSecondary">
        meno
      </AppText>
      {[0, 1, 2, 3, 4].map((level) => (
        <View key={level} style={[styles.legendSquare, { backgroundColor: heat(level) }]} />
      ))}
      <AppText variant="caption" tone="textSecondary">
        più serie
      </AppText>
    </View>
  );
}

/** One bar per stretch of the period; a tap on a bar shows what it holds in the heading. */
function BarChart({ buckets, format }: { buckets: readonly PeriodBucket[]; format: (value: number) => string }) {
  const theme = useTheme();
  const [picked, setPicked] = useState<string | null>(null);
  const most = Math.max(1, ...buckets.map((b) => b.value));
  const shown = buckets.find((b) => b.key === picked) ?? null;
  return (
    <View style={styles.chart}>
      <View style={styles.chartHead}>
        <AppText variant="footnote" weight="600" tone="textSecondary">
          {shown ? shown.title : 'Tocca una barra'}
        </AppText>
        {shown ? (
          <AppText variant="footnote" weight="600" numeric>
            {format(shown.value)}
          </AppText>
        ) : null}
      </View>
      <View style={styles.bars}>
        {buckets.map((b) => (
          <Pressable
            key={b.key}
            onPress={() => {
              haptics.selection();
              setPicked(b.key === picked ? null : b.key);
            }}
            accessibilityRole="button"
            accessibilityLabel={`${b.title}: ${format(b.value)}`}
            style={styles.barSlot}>
            <View style={styles.barTrack}>
              <View
                style={[
                  styles.bar,
                  b.value > 0
                    ? { height: `${Math.max(4, (b.value / most) * 100)}%`, backgroundColor: theme.accent, opacity: picked === null || b.key === picked ? 1 : 0.4 }
                    : { height: 2, backgroundColor: theme.track },
                ]}
              />
            </View>
            <AppText variant="caption" tone={b.key === picked ? 'text' : 'textSecondary'} maxFontSizeMultiplier={1.2}>
              {b.label}
            </AppText>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  page: { gap: Spacing.lg, marginTop: Spacing.lg },
  chapter: { gap: Spacing.md, padding: Spacing.lg, borderRadius: Radius.lg, borderCurve: 'continuous' },
  pressed: { opacity: 0.6 },
  chart: { gap: Spacing.sm },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, alignSelf: 'stretch' },
  arrow: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.35 },
  hero: { paddingHorizontal: Spacing.xs, paddingTop: Spacing.sm, paddingBottom: Spacing.sm, gap: 2, alignItems: 'flex-start' },
  bigNumber: { fontSize: 64, lineHeight: 70, fontWeight: '800', letterSpacing: -1 },
  compare: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, paddingHorizontal: 10, paddingVertical: 4, borderRadius: Radius.pill },
  weeks: { gap: Spacing.xs + 1 },
  week: { flexDirection: 'row', gap: Spacing.xs + 1 },
  dayCell: { flex: 1, aspectRatio: 1 },
  day: { borderRadius: 8, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center' },
  year: { flexDirection: 'row', gap: Spacing.xs },
  yearDays: { paddingTop: 16 },
  yearDay: { height: SQUARE + SQUARE_GAP, lineHeight: SQUARE + SQUARE_GAP, width: 10 },
  yearMonths: { height: 16 },
  yearMonth: { position: 'absolute', top: 0 },
  yearColumns: { flexDirection: 'row', gap: SQUARE_GAP },
  yearColumn: { gap: SQUARE_GAP },
  square: { width: SQUARE, height: SQUARE, borderRadius: 3, borderCurve: 'continuous' },
  legend: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4 },
  legendSquare: { width: 11, height: 11, borderRadius: 3 },
  chartHead: { flexDirection: 'row', justifyContent: 'space-between' },
  bars: { flexDirection: 'row', gap: Spacing.xs },
  barSlot: { flex: 1, alignItems: 'center', gap: Spacing.xs },
  barTrack: { height: 88, width: '100%', alignItems: 'center', justifyContent: 'flex-end' },
  bar: { width: '70%', maxWidth: 24, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  timeRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, minHeight: 50, paddingVertical: Spacing.sm },
  timeChart: { gap: Spacing.xs, marginTop: Spacing.sm },
  record: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, minHeight: 28 },
});
