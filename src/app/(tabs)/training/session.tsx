import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { openCoach } from '@/components/coach-cards';
import { confirmDestructive } from '@/components/prompt';
import { ScreenScroll } from '@/components/screen';
import { WorkoutRecap } from '@/components/workout-recap';
import { useLiveQuery } from '@/db/live';
import { useCoachKey } from '@/services/coach';
import { getHealthBetween } from '@/db/health';
import { formatNumber } from '@/lib/format';
import { Card } from '@/components/card';
import { deleteWorkout, getPreviousOfSameDay, getRecords, getWorkout, renameWorkout } from '@/db/workouts';

/** A finished workout, opened again: the same recap as at its end. */
export default function SessionScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  const { key } = useCoachKey();
  const hasKey = Boolean(key);
  const params = useLocalSearchParams<{ id?: string }>();
  const id = Number(params.id);
  const { data } = useLiveQuery(`session:${id}`, async (database) => {
    const [workout, records, previous] = await Promise.all([getWorkout(database, id), getRecords(database, id), getPreviousOfSameDay(database, id)]);
    // What the Watch measured while it lasted, once Shortcuts has sent it.
    const health = workout?.endedAt ? await getHealthBetween(database, workout.startedAt, workout.endedAt) : null;
    return { workout, records, previous, health };
  }, ['training', 'settings', 'body']);

  if (!data) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }
  const { workout, records, previous, health } = data;
  if (!workout) {
    return (
      <View style={styles.center}>
        <AppText tone="textSecondary">Allenamento eliminato.</AppText>
      </View>
    );
  }

  const remove = async () => {
    const ok = await confirmDestructive({
      title: 'Eliminare l’allenamento?',
      message: 'Sparisce dallo storico e dai record.',
      action: 'Elimina allenamento',
    });
    if (!ok) return;
    await deleteWorkout(db, workout.id);
    router.back();
  };

  return (
    <ScreenScroll>
      <Stack.Screen options={{ title: '' }} />
      <Stack.Toolbar placement="right">
        {/* The coach only from here, when asked: nothing of it on the page. */}
        {hasKey ? (
          <Stack.Toolbar.Menu icon="sparkles" accessibilityLabel="Gemini">
            <Stack.Toolbar.MenuAction
              icon="sparkles"
              onPress={() =>
                openCoach(router, {
                  about: 'Questo allenamento',
                  workout: workout.id,
                  question: 'Com’è andato questo allenamento rispetto alle volte prima, e cosa cambio la prossima volta?',
                })
              }>
              Analizza l’allenamento
            </Stack.Toolbar.MenuAction>
            <Stack.Toolbar.MenuAction icon="bubble.left" onPress={() => openCoach(router, { about: 'Questo allenamento', workout: workout.id })}>
              Chiedi a Gemini
            </Stack.Toolbar.MenuAction>
          </Stack.Toolbar.Menu>
        ) : null}
        <Stack.Toolbar.Button icon="trash" accessibilityLabel="Elimina allenamento" onPress={() => void remove()} />
      </Stack.Toolbar>
      <WorkoutRecap workout={workout} records={records} previous={previous} onRename={(name) => void renameWorkout(db, workout.id, name)} />
      {health && health.samples > 0 ? (
        <Card style={styles.watch}>
          <AppText variant="footnote" weight="600" tone="textSecondary">
            DAL WATCH
          </AppText>
          <View style={styles.watchRow}>
            <WatchNumber value={health.activeKcal} unit="kcal" label="attive" />
            <WatchNumber value={health.avgHeartRate} unit="bpm" label="medio" />
            <WatchNumber value={health.maxHeartRate} unit="bpm" label="massimo" />
          </View>
        </Card>
      ) : null}
    </ScreenScroll>
  );
}

function WatchNumber({ value, unit, label }: { value: number | null; unit: string; label: string }) {
  return (
    <View style={styles.watchCell}>
      <AppText variant="title" weight="700" numeric>
        {value === null ? '—' : formatNumber(Math.round(value), 0)}
        <AppText variant="footnote" tone="textSecondary">{` ${unit}`}</AppText>
      </AppText>
      <AppText variant="footnote" tone="textSecondary">
        {label}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  watch: { marginTop: 16, gap: 8 },
  watchRow: { flexDirection: 'row' },
  watchCell: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
