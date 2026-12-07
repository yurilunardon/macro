import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { ActivityIndicator, StyleSheet, Switch, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Card, ListGroup, Row, SectionTitle } from '@/components/card';
import { LoadChart } from '@/components/charts';
import { confirmDestructive } from '@/components/prompt';
import { RestPicker } from '@/components/rest-picker';
import { ScreenScroll } from '@/components/screen';
import { Spacing } from '@/constants/theme';
import { deleteExercise, getExercise, restFor, updateExerciseOptions } from '@/db/exercises';
import { useLiveQuery } from '@/db/live';
import { getExerciseHistory } from '@/db/workouts';
import { useExerciseNames } from '@/hooks/use-exercise-names';
import { useTheme } from '@/hooks/use-theme';
import { useToday } from '@/hooks/use-today';
import { formatDayTitle, formatMonthName, monthOf } from '@/lib/dates';
import { equipmentLabel, muscleLabel } from '@/lib/exercises';
import { formatNumber } from '@/lib/format';
import { loadPace, loadPoints, loadSummary } from '@/lib/loads';
import { estimateOneRepMax, formatSet, isWorkSet } from '@/lib/training';


/**
 * One exercise: progress of the estimated 1RM, records, every session, and its optional blocks.
 * With `sheet`, the same over a workout in progress (see exercise-info): closed with ✕, without
 * deleting the exercise or leaving for a past session.
 */
export default function ExerciseScreen({ sheet = false }: { sheet?: boolean }) {
  const db = useSQLiteContext();
  const router = useRouter();
  const theme = useTheme();
  const today = useToday();
  const { names } = useExerciseNames();
  const params = useLocalSearchParams<{ id?: string }>();
  const id = Number(params.id);
  const { data } = useLiveQuery(`exercise:${id}`, async (database) => {
    const [exercise, sessions] = await Promise.all([getExercise(database, id), getExerciseHistory(database, id)]);
    return { exercise, sessions };
  }, ['training', 'settings']);

  if (!data) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }
  const { exercise, sessions } = data;
  if (!exercise) {
    return (
      <View style={styles.center}>
        <AppText tone="textSecondary">Esercizio non trovato.</AppText>
      </View>
    );
  }

  const work = sessions.flatMap((s) => s.sets.filter(isWorkSet));
  const best = Math.max(0, ...sessions.map((s) => s.oneRepMax ?? 0));
  const heaviest = Math.max(0, ...work.map((s) => s.weight ?? 0));
  const bestSet = work.reduce<(typeof work)[number] | null>((top, s) => {
    const e1rm = estimateOneRepMax(s.weight, s.reps) ?? 0;
    return e1rm > (top ? (estimateOneRepMax(top.weight, top.reps) ?? 0) : 0) ? s : top;
  }, null);
  const loads = loadSummary(loadPoints(sessions), today);
  const rest = restFor(exercise);

  const editNote = () => router.push({ pathname: '/note-sheet', params: { kind: 'exercise', id: exercise.id, text: exercise.note ?? '' } });

  const remove = async () => {
    const ok = await confirmDestructive({
      title: `${exercise.ref ? 'Nascondere' : 'Eliminare'} «${names(exercise).title}»?`,
      message: 'Gli allenamenti fatti restano nello storico.',
      action: exercise.ref ? 'Nascondi dalla libreria' : 'Elimina esercizio',
    });
    if (!ok) return;
    await deleteExercise(db, exercise.id);
    router.back();
  };

  return (
    <ScreenScroll>
      <Stack.Screen options={{ title: names(exercise).title }} />
      {sheet ? (
        <Stack.Toolbar placement="left">
          <Stack.Toolbar.Button icon="xmark" accessibilityLabel="Chiudi" onPress={() => router.back()} />
        </Stack.Toolbar>
      ) : (
      <Stack.Toolbar placement="right">
        {/* One of the user's own: its name and muscles can be changed. */}
        {exercise.ref ? null : (
          <Stack.Toolbar.Button icon="pencil" accessibilityLabel="Modifica esercizio" onPress={() => router.push({ pathname: '/exercise-new', params: { edit: exercise.id } })} />
        )}
        <Stack.Toolbar.Button
          icon={exercise.ref ? 'eye.slash' : 'trash'}
          accessibilityLabel={exercise.ref ? 'Nascondi dalla libreria' : 'Elimina esercizio'}
          onPress={() => void remove()}
        />
      </Stack.Toolbar>
      )}

      <AppText variant="subhead" tone="textSecondary" style={styles.subtitle}>
        {`${names(exercise).subtitle ? `${names(exercise).subtitle}\n` : ''}${muscleLabel(exercise.muscle)}${exercise.secondary.length ? ` (e ${exercise.secondary.map(muscleLabel).join(', ').toLowerCase()})` : ''} · ${equipmentLabel(exercise.equipment)}`}
      </AppText>

      {exercise.kind !== 'time' ? (
        // Round 23, board 5, option C: the weight used, as steps, each step up marked; then how many,
        // how often and by how much.
        <Card style={styles.card}>
          {loads ? (
            <View>
              <AppText variant="caption" weight="600" tone="textSecondary">
                IL TUO CARICO
              </AppText>
              <View style={styles.hero}>
                <AppText variant="display" weight="800" numeric style={styles.load}>
                  {`${formatNumber(loads.current, 2)} kg`}
                </AppText>
                <AppText variant="headline" numeric style={{ color: loads.gain > 0 ? theme.accent : theme.textSecondary }}>
                  {loads.gain > 0
                    ? `+${formatNumber(loads.gain, 2)} da ${formatMonthName(monthOf(loads.points[0].date)).toLowerCase()}`
                    : loadPace(loads)}
                </AppText>
              </View>
            </View>
          ) : null}
          {loads && loads.points.length > 1 ? <LoadChart points={loads.points} /> : null}
          {loads && loads.points.length > 1 ? (
            <View style={styles.stats}>
              <Stat label={loads.increases === 1 ? 'aumento' : 'aumenti'} value={String(loads.increases)} />
              <Stat label="tra uno e l’altro" value={loads.everyDays !== null ? `${loads.everyDays} gg` : '—'} />
              <Stat label="ogni volta" value={loads.step !== null ? `+${formatNumber(loads.step, 2)}` : '—'} />
            </View>
          ) : null}
          {bestSet ? (
            <AppText variant="footnote" tone="textSecondary">
              {`Carico più alto ${formatNumber(heaviest, 2)} kg · massimale stimato ${formatNumber(best, 1)} kg (Epley), dalla serie ${formatSet(bestSet, exercise.kind)} · ${sessions.length} sedute.`}
            </AppText>
          ) : (
            <AppText variant="footnote" tone="textSecondary">
              Il grafico appare dopo il primo allenamento.
            </AppText>
          )}
        </Card>
      ) : null}

      <SectionTitle>Blocchi</SectionTitle>
      <ListGroup>
        <Row
          title="Registra il RIR"
          subtitle="Ripetizioni che ti restavano a fine serie"
          chevron={false}
          detail={
            <Switch
              value={exercise.trackRir}
              onValueChange={(trackRir) => void updateExerciseOptions(db, exercise.id, { trackRir })}
              trackColor={{ true: theme.accent }}
              accessibilityLabel="Registra il RIR"
            />
          }
        />
        <Row
          title="Nota fissa"
          subtitle={exercise.note ?? 'Regolazioni della macchina, presa, attenzioni'}
          onPress={editNote}
        />
        <Row
          title="Recupero dopo ogni serie"
          subtitle="Parte quando completi una serie"
          chevron={false}
          detail={<RestPicker value={rest} onChange={(seconds) => void updateExerciseOptions(db, exercise.id, { restSeconds: seconds })} />}
        />
      </ListGroup>

      {sessions.length > 0 ? <SectionTitle>Storico</SectionTitle> : null}
      {sessions.length > 0 ? (
        <ListGroup>
          {sessions.slice(0, 30).map((s) => (
            <Row
              key={s.workoutId}
              title={formatDayTitle(s.date, today)}
              subtitle={s.sets.filter(isWorkSet).map((set) => formatSet(set, exercise.kind)).join(' · ')}
              detail={s.oneRepMax !== null ? `${formatNumber(s.oneRepMax, 0)} kg` : undefined}
              onPress={sheet ? undefined : () => router.push({ pathname: '/training/session', params: { id: s.workoutId } })}
            />
          ))}
        </ListGroup>
      ) : null}
    </ScreenScroll>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  const theme = useTheme();
  return (
    <View style={[styles.stat, { backgroundColor: theme.fill }]}>
      <AppText variant="headline" numeric>
        {value}
      </AppText>
      <AppText variant="caption" tone="textSecondary" numberOfLines={2}>
        {label}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  subtitle: { paddingHorizontal: Spacing.lg, paddingBottom: Spacing.md },
  card: { gap: Spacing.lg },
  stats: { flexDirection: 'row', gap: Spacing.md },
  stat: { flex: 1, paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm, borderRadius: 12, borderCurve: 'continuous' },
  load: { fontSize: 34, lineHeight: 40 },
  hero: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: Spacing.sm },
});
