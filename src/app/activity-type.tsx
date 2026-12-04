import { Stack, useLocalSearchParams, usePathname, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { ActivityBadge } from '@/components/activity-badge';
import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { ListGroup, SectionFooter, SectionTitle } from '@/components/card';
import { FieldRow } from '@/components/form';
import { Icon } from '@/components/icon';
import { StepButton } from '@/components/stepper';
import { MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { addActivityType, deleteActivityType, getActivityTypes, updateActivityType } from '@/db/calendar';
import { useLiveQuery } from '@/db/live';
import { useActivityColors } from '@/hooks/use-activity-colors';
import { typePick } from '@/hooks/type-pick';
import { useTheme } from '@/hooks/use-theme';
import { useToday } from '@/hooks/use-today';
import { ACTIVITY_COLORS, ACTIVITY_SYMBOLS, COLOR_NAMES, formatMinutes, GYM_REF, type ActivityType } from '@/lib/calendar';
import { haptics } from '@/services/haptics';
import { deleteWithUndo } from '@/services/undo';

const PER_ROW = 5;
const GAP = 10;

/** A kind of activity: its name, symbol and colour in the calendar, and how long it usually lasts. */
export default function ActivityTypeScreen() {
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { data: types } = useLiveQuery('activity-types', getActivityTypes, ['calendar']);
  if (!types) {
    return (
      <View style={[styles.center, { backgroundColor: theme.background }]}>
        <ActivityIndicator />
      </View>
    );
  }
  return <TypeForm type={id ? (types.find((t) => t.id === Number(id)) ?? null) : null} />;
}

function TypeForm({ type }: { type: ActivityType | null }) {
  const db = useSQLiteContext();
  const router = useRouter();
  const theme = useTheme();
  const colors = useActivityColors();
  const today = useToday();
  // Inside the sheet of Nuova attività, come in from its list of types: back, not close.
  const inSheet = usePathname().startsWith('/activity/');
  const [name, setName] = useState(type?.name ?? '');
  const [symbol, setSymbol] = useState(type?.symbol ?? 'figure.run');
  const [color, setColor] = useState(type?.color ?? 'blue');
  const [minutes, setMinutes] = useState(type?.minutes ?? 60);
  const [kcal, setKcal] = useState(type?.kcalPerHour ?? 250);
  const valid = name.trim() !== '';
  const isGym = type?.ref === GYM_REF;
  // The symbols in squares of a size in points, five to a row, so each symbol sits in the middle.
  const { width } = useWindowDimensions();
  const cell = Math.floor((Math.min(width, MaxContentWidth) - Spacing.lg * 2 - Spacing.md * 2 - GAP * (PER_ROW - 1)) / PER_ROW);

  const save = async () => {
    if (!valid) return;
    const input = { name, symbol, color, minutes, kcalPerHour: kcal };
    if (type) await updateActivityType(db, type.id, input);
    else {
      const id = await addActivityType(db, input);
      // A new type made from Nuova attività is the one chosen: straight back to the form.
      if (inSheet) {
        typePick.pick(id);
        haptics.success();
        router.dismiss(2);
        return;
      }
    }
    haptics.success();
    router.back();
  };

  const remove = () => {
    if (!type) return;
    router.back();
    deleteWithUndo({ key: `activity-type:${type.id}`, title: `${type.name} eliminata`, run: () => deleteActivityType(db, type.id, today) });
  };

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets>
      <Stack.Screen options={{ title: type ? type.name : 'Nuovo tipo' }} />
      {inSheet ? null : (
        <Stack.Toolbar placement="left">
          <Stack.Toolbar.Button icon="xmark" accessibilityLabel="Annulla" onPress={() => router.back()} />
        </Stack.Toolbar>
      )}
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button icon="checkmark" variant="prominent" accessibilityLabel="Salva" disabled={!valid} onPress={() => void save()} />
      </Stack.Toolbar>

      <View style={styles.preview}>
        <ActivityBadge symbol={symbol} color={color} size={64} />
        <AppText variant="headline" tone={name.trim() ? 'text' : 'textTertiary'} numberOfLines={1}>
          {name.trim() || 'Nuovo tipo'}
        </AppText>
      </View>

      {/* No keyboard on opening: the sheet opens at its top, the keyboard comes with a tap on Nome. */}
      <ListGroup>
        <FieldRow label="Nome" value={name} onChangeText={setName} placeholder="Es. Corsa" autoCapitalize="sentences" />
      </ListGroup>

      <SectionTitle>Colore</SectionTitle>
      <View style={[styles.palette, { backgroundColor: theme.card }]}>
        {ACTIVITY_COLORS.map((c) => (
          <Pressable
            key={c}
            onPress={() => {
              haptics.selection();
              setColor(c);
            }}
            accessibilityRole="radio"
            accessibilityState={{ selected: c === color }}
            accessibilityLabel={COLOR_NAMES[c]}
            style={[styles.swatchRing, { borderColor: c === color ? colors[c] : 'transparent' }]}>
            <View style={[styles.swatch, { backgroundColor: colors[c] }]} />
          </Pressable>
        ))}
      </View>

      <SectionTitle>Simbolo</SectionTitle>
      <View style={[styles.symbols, { backgroundColor: theme.card }]}>
        {ACTIVITY_SYMBOLS.map((s) => {
          const on = s === symbol;
          return (
            <Pressable
              key={s}
              onPress={() => {
                haptics.selection();
                setSymbol(s);
              }}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              style={[styles.symbol, { width: cell, height: cell, backgroundColor: on ? colors[color] : theme.fill }]}>
              <Icon name={s} size={22} color={on ? '#FFFFFF' : theme.text} />
            </Pressable>
          );
        })}
      </View>

      <ListGroup style={styles.group}>
        <View style={styles.row}>
          <AppText style={styles.flex}>Durata</AppText>
          <StepButton symbol="minus" label="15 minuti in meno" disabled={minutes <= 15} onPress={() => setMinutes(Math.max(15, minutes - 15))} />
          <AppText numeric style={styles.value}>
            {formatMinutes(minutes)}
          </AppText>
          <StepButton symbol="plus" label="15 minuti in più" disabled={minutes >= 600} onPress={() => setMinutes(Math.min(600, minutes + 15))} />
        </View>
      </ListGroup>
      <SectionFooter>Quella abituale: vale per il tempo nel report quando un’attività non ha la sua.</SectionFooter>

      <ListGroup>
        <View style={styles.row}>
          <AppText style={styles.flex}>Calorie all’ora</AppText>
          <StepButton symbol="minus" label="25 kcal in meno" disabled={kcal <= 0} onPress={() => setKcal(Math.max(0, kcal - 25))} />
          <AppText numeric style={styles.value}>
            {kcal}
          </AppText>
          <StepButton symbol="plus" label="25 kcal in più" disabled={kcal >= 1500} onPress={() => setKcal(Math.min(1500, kcal + 25))} />
        </View>
      </ListGroup>
      <SectionFooter>
        Quante ne bruci in più che stando fermo, in un’ora. Si aggiungono all’obiettivo del giorno quando il Watch non c’è:
        se l’attività la registra il Watch, conta il suo dato.
      </SectionFooter>

      {type && !isGym ? (
        <View style={styles.actions}>
          <Button title="Elimina tipo" variant="destructive" onPress={remove} />
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: Spacing.lg, paddingBottom: Spacing.xxl * 2 },
  flex: { flex: 1 },
  preview: { alignItems: 'center', gap: Spacing.sm, paddingVertical: Spacing.md, marginBottom: Spacing.md },
  group: { marginTop: Spacing.xl },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, minHeight: 52, paddingHorizontal: Spacing.lg },
  value: { minWidth: 92, textAlign: 'center' },
  palette: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    padding: Spacing.md,
    borderRadius: Radius.lg,
    borderCurve: 'continuous',
  },
  swatchRing: { width: 36, height: 36, borderRadius: 18, borderWidth: 2.5, alignItems: 'center', justifyContent: 'center' },
  swatch: { width: 26, height: 26, borderRadius: 13 },
  // Twenty symbols, five to a row.
  symbols: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: GAP,
    padding: Spacing.md,
    borderRadius: Radius.lg,
    borderCurve: 'continuous',
  },
  symbol: { borderRadius: 14, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center' },
  actions: { paddingTop: Spacing.xl },
});
