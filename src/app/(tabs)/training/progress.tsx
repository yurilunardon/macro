import { useMemo, useState, type ReactNode } from 'react';
import { useRouter } from 'expo-router';
import { FlatList, Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

import { AppText } from '@/components/app-text';
import { DayBadge } from '@/components/day-badge';
import { Icon } from '@/components/icon';
import { ScreenScroll } from '@/components/screen';
import { Segmented } from '@/components/segmented';
import { MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { useLiveQuery } from '@/db/live';
import { getLoadProgress, getPeriodRecords, getWorkoutHistory, type WorkoutSummary } from '@/db/workouts';
import { useActivityColors } from '@/hooks/use-activity-colors';
import { useExerciseNames } from '@/hooks/use-exercise-names';
import { useTheme } from '@/hooks/use-theme';
import { useToday } from '@/hooks/use-today';
import { formatWeekdayAbbr, formatWeekdayInitial, monthOf, weekOf, type DateKey } from '@/lib/dates';
import { formatNumber } from '@/lib/format';
import { loadPace } from '@/lib/loads';
import { compareCounts, compareTimes, dayNumber, heatLevel, howOften, monthWeeks, periodRange, restBuckets, setsByDay, timesOf, totalsOf, workoutsBetween, yearWeeks, type Period, type PeriodBucket, type ProgressWorkout } from '@/lib/progress';
import { formatPeriod, shiftPeriod } from '@/lib/report';
import { dayColor, formatDuration, formatWorkoutLengthShort } from '@/lib/training';
import { haptics } from '@/services/haptics';

const PERIODS = [
  { key: 'week', label: 'Settimana' },
  { key: 'month', label: 'Mese' },
  { key: 'year', label: 'Anno' },
] as const;

/**
 * How the training is going, for the week, the month or the year: how many workouts as the big
 * number, then chapters on the page itself, each saying in a line what its numbers mean: how
 * regular it was, how the time went, and the records beaten. The periods are pages side by side,
 * as the days in Alimentazione: the one before comes in under the finger. No kilos lifted: the
 * user does not want them.
 */
export default function ProgressScreen() {
  const today = useToday();
  const { width } = useWindowDimensions();
  const page = Math.min(width, MaxContentWidth);
  const [period, setPeriod] = useState<Period>('month');
  // A day inside the period on screen: today until the pages go back.
  const [anchor, setAnchor] = useState<DateKey>(today);
  const anchors = useMemo(() => periodAnchors(period, today), [period, today]);
  const start = Math.max(0, anchors.findIndex((a) => periodRange(period, a).to >= anchor));
  const { data: history } = useLiveQuery('progress-history', (database) => getWorkoutHistory(database), ['training']);

  const onSettle = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = anchors[Math.max(0, Math.min(anchors.length - 1, Math.round(e.nativeEvent.contentOffset.x / page)))];
    if (next !== undefined && periodRange(period, next).from !== periodRange(period, anchor).from) {
      haptics.selection();
      setAnchor(next);
    }
  };

  return (
    <ScreenScroll>
      <Segmented
        options={PERIODS}
        value={period}
        onChange={(next) => {
          const range = periodRange(period, anchor);
          // The new period around the one on screen: its start, or today while that is the current one.
          setAnchor(range.from <= today && today <= range.to ? today : range.from);
          setPeriod(next);
        }}
      />
      <FlatList
        key={period}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        data={anchors}
        keyExtractor={(a) => a}
        initialScrollIndex={start}
        getItemLayout={(_, index) => ({ length: page, offset: page * index, index })}
        initialNumToRender={1}
        windowSize={3}
        maxToRenderPerBatch={2}
        onMomentumScrollEnd={onSettle}
        style={[styles.pager, { width: page }]}
        renderItem={({ item }) => (
          <View style={[styles.pagerPage, { width: page }]}>
            <PeriodPage period={period} anchor={item} today={today} history={history ?? null} />
          </View>
        )}
      />
    </ScreenScroll>
  );
}

/** The periods from two years back (six for years) to the one of today, the oldest first. */
function periodAnchors(period: Period, today: DateKey): DateKey[] {
  const count = period === 'week' ? 105 : period === 'month' ? 25 : 6;
  return Array.from({ length: count }, (_, i) => shiftPeriod(period, today, i - (count - 1)));
}

/** One period's page. */
function PeriodPage({ period, anchor, today, history }: { period: Period; anchor: DateKey; today: DateKey; history: readonly WorkoutSummary[] | null }) {
  const theme = useTheme();
  const { names } = useExerciseNames();
  const range = periodRange(period, anchor);
  const isCurrent = range.from <= today && today <= range.to;
  const title = isCurrent && period === 'week' ? 'Questa settimana' : formatPeriod(period, anchor);
  const { data: loads } = useLiveQuery(`progress-loads:${range.from}:${range.to}:${today}`, (database) => getLoadProgress(database, range.from, range.to, today), ['training']);
  const [allLoads, setAllLoads] = useState(false);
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
    <View style={styles.page}>
      <View style={styles.hero}>
        <View style={styles.titleRow}>
          <AppText variant="title" weight="800" numberOfLines={1} style={styles.flex}>
            {title}
          </AppText>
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

      {period === 'week' ? (
        // Round 23, option B: seven dots in the colour of the day done, then the week's workouts.
        <>
          <WeekDots from={range.from} workouts={inside} today={today} onOpen={openDay} />
          {inside.length > 0 ? (
            <Chapter title="La settimana" line={howOften(period, totals.count, range.from, range.to, today)}>
              <View>
                {[...inside].sort((a, b) => a.startedAt.localeCompare(b.startedAt)).map((workout, i) => (
                  <WeekWorkout
                    key={workout.id}
                    workout={workout}
                    divided={i > 0}
                    onOpen={() => {
                      haptics.selection();
                      router.push({ pathname: '/training/session', params: { id: workout.id } });
                    }}
                  />
                ))}
              </View>
            </Chapter>
          ) : null}
        </>
      ) : (
      <Chapter title="Costanza" line={totals.count > 0 ? `${howOften(period, totals.count, range.from, range.to, today)} · tocca un giorno` : howOften(period, totals.count, range.from, range.to, today)}>
        {period === 'year' ? <YearGrid workouts={inside} year={Number(range.from.slice(0, 4))} today={today} onOpen={openDay} /> : <DayGrid period={period} from={range.from} workouts={inside} today={today} onOpen={openDay} />}
        <Legend />
      </Chapter>
      )}

      {loads && loads.length > 0 ? (
        // Round 23, board 5: the weight on each exercise, how much it grew and how often; each
        // opens its chart of steps.
        <Chapter title="Carichi" line="Il peso delle serie allenanti · tocca un esercizio">
          <View>
            {(allLoads ? loads : loads.slice(0, 6)).map((l, i) => {
              const still = l.gain <= 0;
              return (
                <Pressable
                  key={l.exercise.id}
                  onPress={() => {
                    haptics.selection();
                    router.push({ pathname: '/training/exercise', params: { id: l.exercise.id } });
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`${names(l.exercise).title}, ${formatNumber(l.summary.current, 2)} chili, ${still ? loadPace(l.summary) : `più ${formatNumber(l.gain, 2)}`}`}
                  style={({ pressed }) => [styles.loadRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.separator }, pressed && styles.pressed]}>
                  <View style={styles.flex}>
                    <AppText weight="600" numberOfLines={1}>
                      {names(l.exercise).title}
                    </AppText>
                    <AppText variant="footnote" tone="textSecondary" numeric numberOfLines={1}>
                      {`${formatNumber(l.summary.current, 2)} kg · ${loadPace(l.summary)}`}
                    </AppText>
                  </View>
                  <AppText weight="700" numeric style={{ color: still ? theme.textSecondary : theme.accent }}>
                    {still ? '=' : `+${formatNumber(l.gain, 2)} kg`}
                  </AppText>
                  <Icon name="chevron.right" size={13} tone="textTertiary" weight="semibold" />
                </Pressable>
              );
            })}
          </View>
          {loads.length > 6 ? (
            <Pressable onPress={() => setAllLoads(!allLoads)} accessibilityRole="button" hitSlop={6}>
              <AppText variant="subhead" weight="600" tone="accent">
                {allLoads ? 'Mostra meno' : `Tutti gli esercizi (${loads.length})`}
              </AppText>
            </Pressable>
          ) : null}
        </Chapter>
      ) : null}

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
    </View>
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

/**
 * The week as seven dots, each filled with the colour of the day of the program done then (Push,
 * Pull, Legs…), empty without a workout, today ringed. A day done opens it.
 */
function WeekDots({ from, workouts, today, onOpen }: { from: DateKey; workouts: readonly WorkoutSummary[]; today: DateKey; onOpen: (day: DateKey) => void }) {
  const theme = useTheme();
  const colors = useActivityColors();
  return (
    <View style={[styles.dots, { backgroundColor: theme.card }]}>
      {weekOf(from).map((day) => {
        const done = workouts.find((w) => w.date === day);
        return (
          <Pressable
            key={day}
            disabled={!done}
            onPress={() => onOpen(day)}
            accessibilityRole={done ? 'button' : undefined}
            accessibilityLabel={`${formatWeekdayAbbr(day)} ${dayNumber(day)}: ${done ? done.name : 'nessun allenamento'}`}
            style={({ pressed }) => [styles.dotCell, pressed && styles.pressed]}>
            <AppText variant="caption" weight="600" tone={day === today ? 'accent' : 'textSecondary'}>
              {formatWeekdayInitial(day)}
            </AppText>
            <View style={[styles.dot, { backgroundColor: done ? colors[dayColor(done.icon)] : theme.fill }, day === today && { borderWidth: 2, borderColor: theme.text }]} />
          </Pressable>
        );
      })}
    </View>
  );
}

/** One workout of the week: its day, its badge, how long and how many sets, its records. */
function WeekWorkout({ workout, divided, onOpen }: { workout: WorkoutSummary; divided: boolean; onOpen: () => void }) {
  const theme = useTheme();
  const colors = useActivityColors();
  const color = colors[dayColor(workout.icon)];
  const seconds = (Date.parse(workout.endedAt) - Date.parse(workout.startedAt)) / 1000;
  const sub = [Number.isFinite(seconds) && seconds > 0 ? formatWorkoutLengthShort(seconds) : null, `${workout.workSets} serie`].filter(Boolean).join(' · ');
  return (
    <Pressable
      onPress={onOpen}
      accessibilityRole="button"
      accessibilityLabel={`${formatWeekdayAbbr(workout.date)} ${dayNumber(workout.date)}, ${workout.name}, ${sub}${workout.records > 0 ? `, ${workout.records} record` : ''}`}
      style={({ pressed }) => [styles.weekRow, divided && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.separator }, pressed && styles.pressed]}>
      <View style={styles.weekDate}>
        <AppText variant="caption" weight="700" style={{ color }}>
          {formatWeekdayAbbr(workout.date)}
        </AppText>
        <AppText variant="title3" weight="700" numeric>
          {dayNumber(workout.date)}
        </AppText>
      </View>
      <DayBadge icon={workout.icon} size={34} />
      <View style={styles.flex}>
        <AppText weight="600" numberOfLines={1}>
          {workout.name}
        </AppText>
        <AppText variant="footnote" tone="textSecondary" numeric numberOfLines={1}>
          {sub}
        </AppText>
      </View>
      {workout.records > 0 ? (
        <View style={styles.recordTag}>
          <Icon name="trophy.fill" size={12} color={theme.ringCloser} />
          <AppText variant="footnote" weight="600" numeric style={{ color: theme.ringCloser }}>
            {String(workout.records)}
          </AppText>
        </View>
      ) : null}
      <Icon name="chevron.right" size={13} tone="textTertiary" weight="semibold" />
    </Pressable>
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
      {/* The year's weeks scroll sideways under the finger; past their ends, the years turn. */}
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
  // Out to the screen's edges: each page keeps the gutters inside.
  pager: { marginHorizontal: -Spacing.lg },
  pagerPage: { paddingHorizontal: Spacing.lg },
  page: { gap: Spacing.lg, marginTop: Spacing.lg },
  chapter: { gap: Spacing.md, padding: Spacing.lg, borderRadius: Radius.lg, borderCurve: 'continuous' },
  pressed: { opacity: 0.6 },
  chart: { gap: Spacing.sm },
  loadRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingVertical: Spacing.sm + 2 },
  dots: { flexDirection: 'row', paddingVertical: Spacing.md, paddingHorizontal: Spacing.sm, borderRadius: Radius.lg, borderCurve: 'continuous' },
  dotCell: { flex: 1, alignItems: 'center', gap: Spacing.xs },
  dot: { width: 26, height: 26, borderRadius: 13 },
  weekRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingVertical: Spacing.sm + 2 },
  weekDate: { width: 36, alignItems: 'center' },
  recordTag: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, alignSelf: 'stretch' },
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
