import { useLocalSearchParams, useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { DayBadge } from '@/components/day-badge';
import { Radius, Spacing } from '@/constants/theme';
import { useLiveQuery } from '@/db/live';
import { getWorkoutHistory, type WorkoutSummary } from '@/db/workouts';
import { useTheme } from '@/hooks/use-theme';
import { formatLongDate, isDateKey } from '@/lib/dates';
import { formatWorkoutLengthShort } from '@/lib/training';

/**
 * A day tapped in the squares of Progressi: what was done that day, in short, with the way to the
 * whole workout. Usually one workout; on a day with two, both.
 */
export default function DayWorkoutsSheet() {
  const router = useRouter();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ date?: string }>();
  const date = isDateKey(params.date) ? params.date : null;
  const { data } = useLiveQuery(`day-workouts:${date}`, async (database) => (date ? (await getWorkoutHistory(database)).filter((w) => w.date === date).reverse() : []), ['training']);
  const open = (id: number) => {
    router.back();
    router.push({ pathname: '/training/session', params: { id } });
  };

  return (
    <View style={[styles.sheet, { backgroundColor: theme.card, paddingBottom: insets.bottom + Spacing.sm }]}>
      {(data ?? []).map((workout) => (
        <DayWorkout key={workout.id} workout={workout} onOpen={() => open(workout.id)} />
      ))}
      {data && data.length === 0 ? (
        <AppText tone="textSecondary" align="center">
          Nessun allenamento questo giorno.
        </AppText>
      ) : null}
    </View>
  );
}

function DayWorkout({ workout, onOpen }: { workout: WorkoutSummary; onOpen: () => void }) {
  const theme = useTheme();
  const seconds = (Date.parse(workout.endedAt) - Date.parse(workout.startedAt)) / 1000;
  const when = [formatLongDate(workout.date), Number.isFinite(seconds) && seconds > 0 ? formatWorkoutLengthShort(seconds) : null].filter(Boolean).join(' · ');
  const tiles = [
    { value: workout.workSets, label: 'serie' },
    { value: workout.exerciseNames.length, label: workout.exerciseNames.length === 1 ? 'esercizio' : 'esercizi' },
    { value: workout.records, label: 'record' },
  ];
  return (
    <View style={styles.workout}>
      <View style={styles.head}>
        <DayBadge icon={workout.icon} size={44} />
        <View style={styles.flex}>
          <AppText variant="title3" weight="700" numberOfLines={1}>
            {workout.name}
          </AppText>
          <AppText variant="subhead" tone="textSecondary" numeric numberOfLines={1}>
            {when}
          </AppText>
        </View>
      </View>
      <View style={styles.tiles}>
        {tiles.map((tile) => (
          <View key={tile.label} style={[styles.tile, { backgroundColor: theme.fill }]}>
            <AppText variant="title2" numeric style={tile.label === 'record' && tile.value > 0 ? { color: theme.ringCloser } : undefined}>
              {String(tile.value)}
            </AppText>
            <AppText variant="footnote" tone="textSecondary">
              {tile.label}
            </AppText>
          </View>
        ))}
      </View>
      <Button title="Apri l’allenamento" onPress={onOpen} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  sheet: { flex: 1, paddingHorizontal: Spacing.lg, paddingTop: Spacing.xl, gap: Spacing.xl },
  workout: { gap: Spacing.lg },
  head: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  tiles: { flexDirection: 'row', gap: Spacing.sm },
  tile: { flex: 1, paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm, borderRadius: Radius.md, borderCurve: 'continuous' },
});
