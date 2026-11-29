import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { ActivityIndicator, Keyboard, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { activityName } from '@/components/plan-day';
import { Segmented } from '@/components/segmented';
import { toast } from '@/components/toast';
import { Radius, Spacing } from '@/constants/theme';
import { applySupplementDay, undoSupplementDay } from '@/db/coach-supplements';
import { useDayPlan } from '@/hooks/use-day-plan';
import { useTheme } from '@/hooks/use-theme';
import { useToday } from '@/hooks/use-today';
import type { DayDose, DoseMove } from '@/lib/coach-supplements';
import { addDays, formatWeekdayName, isDateKey, type DateKey } from '@/lib/dates';
import { clockOf } from '@/lib/plan';
import { formatDose } from '@/lib/supplements';
import { coachFailure } from '@/services/coach';
import { proposeSupplementDay } from '@/services/coach-work';
import { haptics } from '@/services/haptics';

/** What was written, kept while the sheet is closed and opened again. */
let draft = '';

type Stage = { kind: 'write' } | { kind: 'busy' } | { kind: 'failed'; text: string } | { kind: 'proposal'; moves: DoseMove[]; off: ReadonlySet<number> };

/**
 * The user says what they will eat today or tomorrow, and the coach moves that day's supplements to
 * fit: creatine with the carbs, omega 3 with a fatty meal, a shake skipped when the protein is there.
 * Nothing changes until "Applica", and then only that day.
 */
export default function SupplementDaySheet() {
  const db = useSQLiteContext();
  const router = useRouter();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const today = useToday();
  const tomorrow = addDays(today, 1);
  const params = useLocalSearchParams<{ date?: string }>();
  const [date, setDate] = useState<DateKey>(isDateKey(params.date) && params.date === tomorrow ? tomorrow : today);
  const [meals, setMeals] = useState(draft);
  const [stage, setStage] = useState<Stage>({ kind: 'write' });
  const plan = useDayPlan(date, today);
  const gymTypeId = plan.calendar?.gymTypeId ?? null;
  const dayName = formatWeekdayName(date);
  const when = date === today ? 'oggi' : 'domani';

  const doses: DayDose[] = plan.entries.flatMap((e) =>
    e.kind === 'supplement' && !e.done && !e.skipped
      ? [{ supplementId: e.supplement.id, index: e.index, name: e.supplement.name, dose: formatDose(e.supplement.dose, e.supplement.unit), time: e.planned, contents: e.supplement.contents, note: e.supplement.note }]
      : [],
  );
  const activities = plan.items
    .filter((i) => i.kind === 'workout' || i.status !== 'skipped')
    .map((i) => {
      const time = i.kind === 'workout' ? clockOf(i.workout.startedAt) : (i.occurrence.time ?? 'senza ora');
      return `${time} ${activityName(i, plan.types, gymTypeId, plan.calendar?.dayNames ?? new Map())}`;
    });

  const ask = () => {
    Keyboard.dismiss();
    setStage({ kind: 'busy' });
    proposeSupplementDay(db, today, { date, name: dayName, meals, doses, activities })
      .then((moves) => setStage({ kind: 'proposal', moves, off: new Set() }))
      .catch((e: unknown) => setStage({ kind: 'failed', text: coachFailure(e) }));
  };

  const apply = async (moves: DoseMove[]) => {
    await applySupplementDay(db, date, moves);
    draft = '';
    haptics.success();
    router.back();
    toast.show(`Integratori sistemati per ${when}`, 'pills.fill', { label: 'Annulla', onPress: () => void undoSupplementDay(db) });
  };

  if (stage.kind === 'proposal') {
    const picked = stage.moves.filter((_, i) => !stage.off.has(i));
    const toggle = (i: number) => {
      haptics.selection();
      const off = new Set(stage.off);
      if (off.has(i)) off.delete(i);
      else off.add(i);
      setStage({ ...stage, off });
    };
    const kept = doses.filter((d) => !stage.moves.some((m) => m.supplementId === d.supplementId && m.index === d.index));
    return (
      <View style={[styles.sheet, { backgroundColor: theme.card, paddingBottom: insets.bottom + Spacing.sm }]}>
        <View style={styles.title}>
          <Icon name="sparkles" size={18} tone="accent" />
          <AppText variant="title2">La proposta del coach</AppText>
        </View>
        <ScrollView style={styles.flex} contentContainerStyle={styles.moves}>
          {stage.moves.length === 0 ? (
            <AppText tone="textSecondary">{`Per come mangi ${when}, gli integratori vanno bene dove sono.`}</AppText>
          ) : null}
          {stage.moves.map((m, i) => {
            const on = !stage.off.has(i);
            return (
              <Pressable
                key={`${m.supplementId}:${m.index}`}
                onPress={() => toggle(i)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={`${m.name}: ${m.to ? `dalle ${m.from} alle ${m.to}` : `salta ${when}`}. ${m.why}`}
                style={[styles.move, { borderTopColor: theme.separator }]}>
                <Icon name={on ? 'checkmark.circle.fill' : 'circle'} size={24} color={on ? theme.accent : theme.textTertiary} />
                <View style={styles.flex}>
                  <AppText variant="headline">
                    {m.name}
                    <AppText variant="body" tone="textSecondary">{` · ${m.dose}`}</AppText>
                  </AppText>
                  {m.to ? (
                    <AppText variant="subhead" numeric>
                      <AppText variant="subhead" tone="textSecondary" style={styles.struck}>
                        {m.from}
                      </AppText>
                      <AppText variant="subhead" tone="textSecondary">{'  →  '}</AppText>
                      <AppText variant="subhead" weight="700" tone="accent">
                        {m.to}
                      </AppText>
                    </AppText>
                  ) : (
                    <AppText variant="subhead" weight="700" tone="warning">
                      {`Salta ${when}`}
                    </AppText>
                  )}
                  {m.why ? (
                    <AppText variant="subhead" style={styles.why}>
                      {m.why}
                    </AppText>
                  ) : null}
                </View>
              </Pressable>
            );
          })}
          {stage.moves.length > 0 && kept.length > 0 ? (
            <AppText variant="footnote" tone="textSecondary" style={styles.kept}>
              {`Restano come sono: ${kept.map((d) => `${d.name} alle ${d.time}`).join(', ')}.`}
            </AppText>
          ) : null}
        </ScrollView>
        <View style={styles.buttons}>
          {stage.moves.length > 0 ? (
            <Button title={`Applica a ${dayName}`} disabled={picked.length === 0} onPress={() => void apply(picked)} />
          ) : null}
          <Button title={stage.moves.length > 0 ? 'Lascia com’è' : 'Chiudi'} variant="plain" onPress={() => router.back()} />
          <AppText variant="caption" tone="textSecondary" align="center">
            Solo per quel giorno. Non è un consiglio medico.
          </AppText>
        </View>
      </View>
    );
  }

  const busy = stage.kind === 'busy';
  return (
    <View style={[styles.sheet, { backgroundColor: theme.card, paddingBottom: insets.bottom + Spacing.sm }]}>
      <AppText variant="title2">{`Cosa mangi ${when}?`}</AppText>
      <Segmented
        options={[
          { key: today, label: 'Oggi' },
          { key: tomorrow, label: 'Domani' },
        ]}
        value={date}
        onChange={(next) => {
          setDate(next);
          if (stage.kind === 'failed') setStage({ kind: 'write' });
        }}
      />
      <TextInput
        value={meals}
        onChangeText={(text) => {
          draft = text;
          setMeals(text);
        }}
        multiline
        editable={!busy}
        placeholder="Colazione alle 7 solo caffè, pranzo alle 13:30 pasta e salmone, cena alle 22:45 dopo la palestra…"
        placeholderTextColor={theme.textTertiary}
        accessibilityLabel={`Cosa mangi ${when}`}
        style={[styles.input, { color: theme.text, backgroundColor: theme.fill }]}
      />
      <AppText variant="footnote" tone="textSecondary">
        {plan.ready && doses.length === 0
          ? `Nessun integratore da prendere ${when}.`
          : `Il coach sa già ${activities.length > 0 ? `cosa fai ${when} (${activities.join(', ')})` : `che ${when} è riposo`} e quali integratori prendi, con le dosi. Bastano orari e cosa c’è nel piatto, a grandi linee.`}
      </AppText>
      {stage.kind === 'failed' ? (
        <AppText variant="footnote" tone="danger">
          {`Il coach non ha risposto: ${stage.text.charAt(0).toLowerCase()}${stage.text.slice(1)}.`}
        </AppText>
      ) : null}
      {busy ? (
        <View style={styles.busy}>
          <ActivityIndicator />
          <AppText variant="subhead" tone="textSecondary">
            Il coach sta sistemando gli integratori…
          </AppText>
        </View>
      ) : (
        <Button
          title={stage.kind === 'failed' ? 'Riprova' : 'Chiedi al coach'}
          icon={<Icon name="sparkles" size={17} color={theme.onAccent} />}
          disabled={meals.trim().length < 3 || doses.length === 0 || !plan.ready}
          onPress={ask}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  sheet: { flex: 1, paddingHorizontal: Spacing.lg, paddingTop: Spacing.xl, gap: Spacing.md },
  title: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  input: { minHeight: 120, maxHeight: 200, fontSize: 17, lineHeight: 22, padding: Spacing.md, borderRadius: Radius.md, borderCurve: 'continuous', textAlignVertical: 'top' },
  busy: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.sm, minHeight: 50 },
  moves: { paddingBottom: Spacing.md },
  move: { flexDirection: 'row', gap: Spacing.md, paddingVertical: Spacing.md, borderTopWidth: StyleSheet.hairlineWidth },
  struck: { textDecorationLine: 'line-through' },
  why: { marginTop: 2 },
  kept: { paddingTop: Spacing.md },
  buttons: { gap: Spacing.xs },
});
