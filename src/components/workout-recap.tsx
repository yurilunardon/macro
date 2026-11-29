import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, FadeIn, FadeInDown, useAnimatedReaction, useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import type { SFSymbol } from 'expo-symbols';

import { Radius, Spacing } from '@/constants/theme';
import type { getRecords, Workout, WorkoutExercise } from '@/db/workouts';
import { useExerciseNames } from '@/hooks/use-exercise-names';
import { useTheme } from '@/hooks/use-theme';
import { formatLongDate } from '@/lib/dates';
import { isWarmUp } from '@/lib/exercises';
import { clockOf } from '@/lib/plan';
import { countLabel } from '@/lib/format';
import { compareWorkouts, estimateOneRepMax, exerciseChange, formatSeconds, formatWorkoutLength, formatWorkoutLengthShort, isWorkSet, setTimes, tonnage, type ExerciseChange, type WorkoutNumbers } from '@/lib/training';

import { AppText } from './app-text';
import { EditableTitle } from './editable-title';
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

  return (
    <View style={styles.recap}>
      <Animated.View entering={arriving ? FadeIn.delay(RECAP_AFTER_MS).duration(280) : undefined} style={styles.head}>
        {onRename ? (
          <EditableTitle value={workout.name} accessibilityLabel="Nome dell’allenamento" onChange={onRename} style={styles.title} />
        ) : (
          <AppText variant="display" numberOfLines={2}>
            {workout.name}
          </AppText>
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
        {change ? <Change change={change} record={record} /> : null}
      </View>
      <SetTable sets={done} kind={kind} range={range} record={best} />
    </View>
  );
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

/** Whether the exercise grew, stayed the same or set a record, and by how much, in a label. */
function Change({ change, record }: { change: ExerciseChange; record: boolean }) {
  const theme = useTheme();
  const look: { icon: SFSymbol; word: string | null; color: string } =
    change.trend === 'new'
      ? { icon: 'sparkles', word: 'Prima volta', color: theme.textSecondary }
      : record
        ? { icon: 'trophy.fill', word: change.trend === 'up' ? null : 'Record', color: theme.ringCloser }
        : change.trend === 'up'
          ? { icon: 'arrow.up', word: null, color: theme.accent }
          : change.trend === 'down'
            ? { icon: 'arrow.down', word: null, color: theme.warning }
            : { icon: 'equal', word: 'Come l’altra volta', color: theme.textSecondary };
  const text = change.trend === 'up' || change.trend === 'down' ? change.label : look.word;
  const label = record ? `Record${change.trend === 'up' ? `, ${change.label}` : ''}` : change.trend === 'up' ? `Meglio dell’altra volta, ${change.label}` : change.trend === 'down' ? `Peggio dell’altra volta, ${change.label}` : (look.word ?? '');
  return (
    <View accessible accessibilityLabel={label} style={[styles.change, { backgroundColor: `${look.color}22` }]}>
      <Icon name={look.icon} size={11} weight="bold" color={look.color} />
      <AppText variant="footnote" weight="700" numeric style={{ color: look.color }}>
        {text}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  recap: { gap: Spacing.lg },
  head: { gap: 2 },
  // As the display text it replaces, without the page title's own spacing.
  title: { fontSize: 40, lineHeight: 46, letterSpacing: -0.5, marginBottom: 0, paddingHorizontal: 0 },
  exercises: { gap: Spacing.sm },
  exerciseHead: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm, paddingBottom: Spacing.sm },
  number: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, minHeight: 52, paddingVertical: Spacing.sm },
  warmUp: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, minHeight: 48 },
  exercise: { paddingHorizontal: Spacing.lg, paddingTop: Spacing.md, paddingBottom: Spacing.xs, borderRadius: Radius.lg, borderCurve: 'continuous' },
  change: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, borderCurve: 'continuous' },
  // Set apart from the app's own words: the book's voice, with the opening quote hanging on its left.
  note: { paddingLeft: 28 },
  noteMark: { position: 'absolute', left: 0, top: -6, fontFamily: 'ui-serif', fontSize: 48, lineHeight: 56 },
  noteText: { fontFamily: 'ui-serif', fontStyle: 'italic', fontSize: 18, lineHeight: 24 },
});
