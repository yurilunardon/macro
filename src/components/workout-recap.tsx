import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { Easing, FadeIn, FadeInDown, FadeOut, useAnimatedReaction, useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import type { SFSymbol } from 'expo-symbols';

import { Radius, Spacing } from '@/constants/theme';
import type { getRecords, Workout, WorkoutExercise } from '@/db/workouts';
import { useActivityColors } from '@/hooks/use-activity-colors';
import { useExerciseNames } from '@/hooks/use-exercise-names';
import { useTheme } from '@/hooks/use-theme';
import { formatLongDate } from '@/lib/dates';
import { isWarmUp } from '@/lib/exercises';
import { clockOf } from '@/lib/plan';
import { countLabel } from '@/lib/format';
import { compareWorkouts, estimateOneRepMax, exerciseChange, formatSetShort, formatSeconds, formatWorkoutLength, formatWorkoutLengthShort, isWorkSet, dayColor, setTimes, tonnage, type ExerciseChange, type WorkoutNumbers } from '@/lib/training';

import { haptics } from '@/services/haptics';

import { AppText } from './app-text';
import { DayBadge } from './day-badge';
import { EditableTitle } from './editable-title';
import { GlowCard } from './glow-card';
import { Icon } from './icon';
import { SetTable } from './set-lines';

type Records = Awaited<ReturnType<typeof getRecords>>;

/** One after the other, the first ones first, without any bounce, once the tick has gone. */
const STAGGER = 45;
export const RECAP_AFTER_MS = 1250;
const rowIn = (index: number) => FadeInDown.delay(RECAP_AFTER_MS + index * STAGGER).duration(280);

/** How long the numbers take to grow, each starting a little after the one above. */
const COUNT_MS = 1100;
const COUNT_STAGGER = 120;

type WorkoutRecapProps = {
  workout: Workout;
  records: Records;
  /** The last workout of the same day of the program: its numbers are beside these when reopened. */
  previous?: Workout | null;
  /** At the end of a workout, its rows come in one after the other and its numbers grow. */
  arriving?: boolean;
  /** With it, the name is renamed by tapping it, as a program's. */
  onRename?: (name: string) => void;
};

/**
 * What a workout was: its numbers, then each exercise in a card with all its sets and whether it
 * grew, and last the note, in the user's own words. At its end the numbers grow into place, on their own; reopened later they
 * have last time's beside them.
 */
export function WorkoutRecap({ workout, records, previous = null, arriving = false, onRename }: WorkoutRecapProps) {
  const theme = useTheme();
  const activityColors = useActivityColors();
  const { names } = useExerciseNames();
  const numbersOf = (w: Workout): WorkoutNumbers => ({
    seconds: w.endedAt ? (new Date(w.endedAt).getTime() - new Date(w.startedAt).getTime()) / 1000 : 0,
    sets: w.exercises.flatMap((e) => e.sets).filter(isWorkSet).length,
    lifted: tonnage(w.exercises.flatMap((e) => e.sets)),
  });
  const numbers = numbersOf(workout);
  const compared = previous && !arriving ? compareWorkouts(numbers, numbersOf(previous)) : null;
  const rows: { label: string; value: number; format: (value: number) => string; compare?: string }[] = [
    { label: 'Durata', value: numbers.seconds, format: formatWorkoutLength, compare: compared ? sinceLastTime(compared.duration) : undefined },
  ];
  // At its end, the sets done, counting up; no kilos lifted, which the user does not want. Looked
  // at later, only the times: the sets and the load are with each exercise below.
  if (arriving) rows.push({ label: 'Serie fatte', value: numbers.sets, format: String });
  // Reopened later, also how the time went: known for the sets ticked since it is kept.
  const times = arriving ? null : setTimes(workout.exercises.flatMap((e) => e.sets));
  if (times?.between != null) rows.push({ label: 'Tempo medio tra due serie', value: times.between, format: formatSeconds });
  if (times?.work != null) rows.push({ label: 'Durata media di una serie', value: times.work, format: formatSeconds });
  const recordOf = (exercise: WorkoutExercise) => records.some((r) => r.exercise.id === exercise.exercise.id);

  const title = onRename ? (
    <EditableTitle value={workout.name} accessibilityLabel="Nome dell’allenamento" onChange={onRename} style={styles.title} />
  ) : (
    <AppText variant="display" numberOfLines={2}>
      {workout.name}
    </AppText>
  );
  const top = (
    <>
      <Animated.View entering={arriving ? FadeIn.delay(RECAP_AFTER_MS).duration(280) : undefined} style={styles.head}>
        {workout.icon ? (
          <View style={styles.titleRow}>
            <DayBadge icon={workout.icon} size={40} />
            <View style={styles.flex}>{title}</View>
          </View>
        ) : (
          title
        )}
        <AppText variant="subhead" tone="textSecondary" numeric>
          {workout.endedAt ? `${formatLongDate(workout.date)} · dalle ${clockOf(workout.startedAt)} alle ${clockOf(workout.endedAt)}` : formatLongDate(workout.date)}
        </AppText>
      </Animated.View>

      <Animated.View entering={arriving ? rowIn(1) : undefined}>
        {rows.map((row, index) => (
          <View key={row.label} style={[styles.number, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.separator }]}>
            <View style={styles.flex}>
              <AppText variant="subhead" tone="textSecondary">
                {row.label}
              </AppText>
              {row.compare ? (
                <AppText variant="footnote" tone="textSecondary">
                  {row.compare}
                </AppText>
              ) : null}
            </View>
            {arriving ? (
              <CountUp to={row.value} format={row.format} delay={RECAP_AFTER_MS + index * COUNT_STAGGER} />
            ) : (
              <AppText variant="title2" numeric numberOfLines={1}>
                {row.format(row.value)}
              </AppText>
            )}
          </View>
        ))}
      </Animated.View>
    </>
  );

  return (
    <View style={styles.recap}>
      {/* The workout's main card (round 26, rule 1): lit from its corner by its day's colour. */}
      {workout.icon ? (
        // Arriving, the card itself waits for the tick to be gone: only then does its colour show.
        <Animated.View entering={arriving ? FadeIn.delay(RECAP_AFTER_MS).duration(280) : undefined}>
          <GlowCard color={activityColors[dayColor(workout.icon)]} style={styles.heroCard}>
            {top}
          </GlowCard>
        </Animated.View>
      ) : (
        top
      )}

      <View style={styles.exercises}>
        {workout.exercises.map((exercise, index) => {
          if (isWarmUp(exercise.exercise)) {
            const seconds = exercise.sets[0]?.seconds ?? null;
            return (
              <Animated.View key={exercise.id} entering={arriving ? rowIn(index + 2) : undefined} style={[styles.exercise, styles.warmUp, { backgroundColor: theme.card }]}>
                <Icon name="flame.fill" size={15} tone="warning" />
                <AppText numberOfLines={1} style={styles.flex}>
                  Riscaldamento
                </AppText>
                {seconds !== null ? (
                  <AppText variant="subhead" weight="600" numeric>
                    {formatWorkoutLengthShort(seconds)}
                  </AppText>
                ) : null}
              </Animated.View>
            );
          }
          const work = exercise.sets.filter(isWorkSet);
          return (
            <Animated.View key={exercise.id} entering={arriving ? rowIn(index + 2) : undefined}>
              <ExerciseCard
                name={names(exercise.exercise).title}
                exercise={exercise}
                change={work.length > 0 ? exerciseChange(work, exercise.previous, exercise.exercise.kind) : null}
                record={recordOf(exercise)}
                withWas={!arriving}
              />
            </Animated.View>
          );
        })}
      </View>

      {/* The last word, the user's: with the rest, after the tick. */}
      {workout.notes ? (
        <Animated.View entering={arriving ? rowIn(workout.exercises.length + 2) : undefined} style={styles.note}>
          <AppText accessible={false} style={[styles.noteMark, { color: theme.textTertiary }]}>
            “
          </AppText>
          <AppText style={styles.noteText}>{workout.notes}</AppText>
        </Animated.View>
      ) : null}
    </View>
  );
}

/** "8 min in più dell’ultima volta", "Come l’ultima volta". */
function sinceLastTime(duration: string): string {
  const same = 'come l’ultima volta';
  return duration === same ? 'Come l’ultima volta' : `${duration} dell’ultima volta`;
}

/**
 * An exercise of the workout: its name and plan, how it went against last time in a label on the
 * right, and every set in a table, as in the workout.
 */
function ExerciseCard({
  name,
  exercise,
  change,
  record,
  withWas,
}: {
  name: string;
  exercise: WorkoutExercise;
  change: ExerciseChange | null;
  record: boolean;
  withWas: boolean;
}) {
  const theme = useTheme();
  const done = exercise.sets.filter((set) => set.done);
  const work = done.filter(isWorkSet);
  const kind = exercise.exercise.kind;
  if (work.length === 0) {
    return (
      <View style={[styles.exercise, { backgroundColor: theme.card }]}>
        <AppText variant="headline" numberOfLines={2} tone="textSecondary">
          {name}
        </AppText>
        <AppText variant="footnote" tone="textSecondary">
          Saltato
        </AppText>
      </View>
    );
  }
  const range = exercise.repMin !== null && exercise.repMax !== null ? { min: exercise.repMin, max: exercise.repMax } : null;
  // The set of the record: the best estimated 1RM among those done.
  let best: number | null = null;
  if (record) {
    let top = 0;
    done.forEach((set, index) => {
      const e1rm = isWorkSet(set) ? estimateOneRepMax(set.weight, set.reps) : null;
      if (e1rm !== null && e1rm > top) {
        top = e1rm;
        best = index;
      }
    });
  }
  const plan = [countLabel(work.length, 'serie', 'serie'), range ? `${range.min}–${range.max} ${kind === 'time' ? 's' : 'rip'}` : null, withWas && change?.was ? `era ${change.was}` : null]
    .filter(Boolean)
    .join(' · ');
  return (
    <View style={[styles.exercise, { backgroundColor: theme.card }]}>
      <View style={styles.exerciseHead}>
        <View style={styles.flex}>
          <AppText variant="headline" numberOfLines={2}>
            {name}
          </AppText>
          <AppText variant="footnote" tone="textSecondary" numeric numberOfLines={1}>
            {plan}
          </AppText>
        </View>
        {change ? <Change change={change} record={record} same={change.trend === 'same' ? topSetText(work, kind) : null} /> : null}
      </View>
      <SetTable sets={done} kind={kind} range={range} record={best} />
    </View>
  );
}

/** The best set as "80 × 10": the heaviest, then the most reps. */
function topSetText(sets: readonly WorkoutExercise['sets'][number][], kind: WorkoutExercise['exercise']['kind']): string | null {
  const best = [...sets].sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0) || (b.reps ?? b.seconds ?? 0) - (a.reps ?? a.seconds ?? 0))[0];
  return best ? formatSetShort(best, kind) : null;
}

/** A number growing from nothing to its value, slowing down as it gets there. */
function CountUp({ to, format, delay }: { to: number; format: (value: number) => string; delay: number }) {
  const reduced = useReducedMotion();
  const value = useSharedValue(reduced ? to : 0);
  const [shown, setShown] = useState(reduced ? to : 0);
  useEffect(() => {
    if (!reduced) value.set(withDelay(delay, withTiming(to, { duration: COUNT_MS, easing: Easing.out(Easing.cubic) })));
  }, [value, to, delay, reduced]);
  useAnimatedReaction(
    () => Math.round(value.get()),
    (now, before) => {
      if (before !== null && now !== before) scheduleOnRN(setShown, now);
    },
  );
  return (
    <AppText variant="title2" numeric numberOfLines={1}>
      {format(shown)}
    </AppText>
  );
}

/**
 * How the exercise went against last time (round 26, option B): a symbol in a circle with its
 * number beside it, ↑ better, = the same, ↓ worse, the cup for a record. A tap says it in words, in
 * a small bubble that goes away by itself.
 */
function Change({ change, record, same }: { change: ExerciseChange; record: boolean; same: string | null }) {
  const theme = useTheme();
  const [said, setSaid] = useState(false);
  useEffect(() => {
    if (!said) return;
    const timer = setTimeout(() => setSaid(false), 3200);
    return () => clearTimeout(timer);
  }, [said]);
  const look: { icon: SFSymbol; color: string } =
    change.trend === 'new'
      ? { icon: 'sparkles', color: theme.textSecondary }
      : record
        ? { icon: 'trophy.fill', color: theme.ringCloser }
        : change.trend === 'up'
          ? { icon: 'arrow.up', color: theme.accent }
          : change.trend === 'down'
            ? { icon: 'arrow.down', color: theme.warning }
            : { icon: 'equal', color: theme.textSecondary };
  const number = change.trend === 'up' || change.trend === 'down' ? change.label : change.trend === 'same' ? same : null;
  const words =
    change.trend === 'new'
      ? 'Prima volta con questo esercizio'
      : record
        ? `Record${change.trend === 'up' ? `: ${change.label} sull’altra volta` : ''}`
        : change.trend === 'up'
          ? `Meglio dell’altra volta: ${change.label}`
          : change.trend === 'down'
            ? `Peggio dell’altra volta: ${change.label}`
            : `Come l’altra volta${same ? `: ${same}` : ''}`;
  return (
    <View style={styles.changeSlot}>
      <Pressable
        onPress={() => {
          haptics.selection();
          setSaid(!said);
        }}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={words}
        style={({ pressed }) => [styles.change, pressed && styles.pressed]}>
        <View style={[styles.changeCircle, { backgroundColor: `${look.color}26` }]}>
          <Icon name={look.icon} size={12} weight="bold" color={look.color} />
        </View>
        {number ? (
          <AppText variant="footnote" weight="700" numeric style={{ color: look.color }}>
            {number}
          </AppText>
        ) : null}
      </Pressable>
      {said ? (
        <Animated.View entering={FadeIn.duration(140)} exiting={FadeOut.duration(140)} style={[styles.bubble, { backgroundColor: theme.cardPressed }]} pointerEvents="none">
          <AppText variant="footnote" numberOfLines={2}>
            {words}
          </AppText>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  recap: { gap: Spacing.lg },
  head: { gap: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  heroCard: { paddingHorizontal: Spacing.lg, paddingTop: Spacing.lg, paddingBottom: Spacing.xs },
  // As the display text it replaces, without the page title's own spacing.
  title: { fontSize: 40, lineHeight: 46, letterSpacing: -0.5, marginBottom: 0, paddingHorizontal: 0 },
  exercises: { gap: Spacing.sm },
  exerciseHead: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm, paddingBottom: Spacing.sm, zIndex: 2 },
  number: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, minHeight: 52, paddingVertical: Spacing.sm },
  warmUp: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, minHeight: 48 },
  exercise: { paddingHorizontal: Spacing.lg, paddingTop: Spacing.md, paddingBottom: Spacing.xs, borderRadius: Radius.lg, borderCurve: 'continuous' },
  changeSlot: { zIndex: 2, alignItems: 'flex-end' },
  change: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  changeCircle: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
  bubble: { position: 'absolute', top: 30, right: 0, width: 220, paddingHorizontal: 11, paddingVertical: 7, borderRadius: 10, borderCurve: 'continuous' },
  // Set apart from the app's own words: the book's voice, with the opening quote hanging on its left.
  note: { paddingLeft: 28 },
  noteMark: { position: 'absolute', left: 0, top: -6, fontFamily: 'ui-serif', fontSize: 48, lineHeight: 56 },
  noteText: { fontFamily: 'ui-serif', fontStyle: 'italic', fontSize: 18, lineHeight: 24 },
});
