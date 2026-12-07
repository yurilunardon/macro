import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { ListGroup, SectionFooter, SectionTitle } from '@/components/card';
import { FieldRow, Segmented } from '@/components/form';
import { Fold } from '@/components/fold';
import { Icon } from '@/components/icon';
import { MenuButton } from '@/components/menu-button';
import { Spacing } from '@/constants/theme';
import { applyPick, isPickerTarget } from '@/db/exercise-picks';
import { getExercise, insertExercise, updateExercise } from '@/db/exercises';
import { useTheme } from '@/hooks/use-theme';
import { EQUIPMENT, MUSCLES, equipmentLabel, muscleLabel, type Equipment, type ExerciseKind, type Muscle } from '@/lib/exercises';
import { haptics } from '@/services/haptics';

const KINDS: readonly { key: ExerciseKind; label: string }[] = [
  { key: 'weight', label: 'Peso' },
  { key: 'bodyweight', label: 'Corpo libero' },
  { key: 'time', label: 'A tempo' },
];

/**
 * A custom exercise, with the name used in the user's gym: its main muscle and the ones it works
 * besides (half a set each in the program's check). With `edit`, one of the user's changed.
 */
export default function NewExerciseScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  const theme = useTheme();
  const params = useLocalSearchParams<{ target?: string; id?: string; name?: string; edit?: string }>();
  const editing = params.edit ? Number(params.edit) : null;
  const [name, setName] = useState(params.name ?? '');
  const [muscle, setMuscle] = useState<Muscle>('chest');
  const [equipment, setEquipment] = useState<Equipment>('machine');
  const [kind, setKind] = useState<ExerciseKind>('weight');
  const [secondary, setSecondary] = useState<Muscle[]>([]);
  const [showSecondary, setShowSecondary] = useState(false);
  const [saving, setSaving] = useState(false);

  // Changing one: what it is now.
  useEffect(() => {
    if (editing === null) return;
    void getExercise(db, editing).then((e) => {
      if (!e) return;
      setName(e.name);
      setMuscle(e.muscle);
      setSecondary(e.secondary.filter((m) => m !== e.muscle));
      setEquipment(e.equipment);
      setKind(e.kind);
    });
  }, [db, editing]);

  const toggleSecondary = (m: Muscle) => {
    haptics.selection();
    setSecondary((now) => (now.includes(m) ? now.filter((x) => x !== m) : [...now, m]));
  };
  const secondaryLabel = MUSCLES.filter((m) => secondary.includes(m.key) && m.key !== muscle).map((m) => m.label).join(', ');
  const valid = name.trim().length > 1;

  const save = async () => {
    if (!valid) return;
    setSaving(true);
    try {
      const draft = { name, muscle, secondary: secondary.filter((m) => m !== muscle), equipment, kind };
      if (editing !== null) {
        await updateExercise(db, editing, draft);
        haptics.success();
        router.back();
        return;
      }
      const id = await insertExercise(db, draft);
      const exercise = await getExercise(db, id);
      haptics.success();
      if (exercise && isPickerTarget(params.target) && params.id) {
        await applyPick(db, params.target, Number(params.id), exercise);
        // Close this sheet and the picker under it.
        router.dismiss(2);
      } else {
        router.back();
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <ScrollView style={{ backgroundColor: theme.background }} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <AppText variant="title2">{editing !== null ? 'Modifica esercizio' : 'Nuovo esercizio'}</AppText>
      <ListGroup>
        <FieldRow label="Nome" value={name} onChangeText={setName} placeholder="Es. Panca Technogym" autoCapitalize="sentences" autoFocus={editing === null} />
      </ListGroup>

      <SectionTitle>Muscolo e attrezzo</SectionTitle>
      <ListGroup>
        <View style={styles.row}>
          <AppText style={styles.flex}>Muscolo principale</AppText>
          <MenuButton
            icon="figure.arms.open"
            title={muscleLabel(muscle)}
            accessibilityLabel="Muscolo principale"
            groups={[{ actions: MUSCLES.map((m) => ({ label: m.label, icon: 'circle' as const, checked: m.key === muscle, onPress: () => setMuscle(m.key) })) }]}
          />
        </View>
        <Pressable
          onPress={() => setShowSecondary(!showSecondary)}
          accessibilityRole="button"
          accessibilityState={{ expanded: showSecondary }}
          style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.cardPressed }]}>
          <AppText style={styles.flex}>Muscoli secondari</AppText>
          <AppText tone="textSecondary" numberOfLines={1} style={styles.value}>
            {secondaryLabel || 'Nessuno'}
          </AppText>
          <Icon name={showSecondary ? 'chevron.up' : 'chevron.down'} size={13} tone="textTertiary" />
        </Pressable>
        <Fold open={showSecondary}>
          {MUSCLES.filter((m) => m.key !== muscle).map((m) => {
            const on = secondary.includes(m.key);
            return (
              <Pressable
                key={m.key}
                onPress={() => toggleSecondary(m.key)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                style={({ pressed }) => [styles.check, { borderTopColor: theme.separator }, pressed && { backgroundColor: theme.cardPressed }]}>
                <AppText style={styles.flex}>{m.label}</AppText>
                {on ? <Icon name="checkmark" size={15} weight="semibold" tone="accent" /> : null}
              </Pressable>
            );
          })}
        </Fold>
        <View style={styles.row}>
          <AppText style={styles.flex}>Attrezzo</AppText>
          <MenuButton
            icon="dumbbell"
            title={equipmentLabel(equipment)}
            accessibilityLabel="Attrezzo"
            groups={[{ actions: EQUIPMENT.map((e) => ({ label: e.label, icon: 'circle' as const, checked: e.key === equipment, onPress: () => setEquipment(e.key) })) }]}
          />
        </View>
      </ListGroup>

      <SectionFooter>I secondari contano mezza serie ciascuno nella validità della scheda: per le spinte a 60° le spalle sono il principale, petto e tricipiti i secondari.</SectionFooter>

      <SectionTitle>Come si misura</SectionTitle>
      <Segmented options={KINDS} value={kind} onChange={setKind} />
      <SectionFooter>
        {kind === 'weight'
          ? 'Chili e ripetizioni per ogni serie.'
          : kind === 'bodyweight'
            ? 'Ripetizioni, con l’eventuale zavorra in chili.'
            : 'Secondi di tenuta, come nel plank.'}
      </SectionFooter>

      <View style={styles.actions}>
        <Button title={editing !== null ? 'Salva modifiche' : 'Salva esercizio'} onPress={() => void save()} disabled={!valid} loading={saving} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: Spacing.lg, paddingTop: Spacing.xl, gap: Spacing.sm, paddingBottom: Spacing.xxl },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingLeft: Spacing.lg, paddingRight: Spacing.md },
  flex: { flex: 1 },
  value: { maxWidth: '55%', marginRight: Spacing.sm },
  check: { flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingLeft: Spacing.xl, paddingRight: Spacing.lg, borderTopWidth: StyleSheet.hairlineWidth },
  actions: { paddingTop: Spacing.lg },
});
