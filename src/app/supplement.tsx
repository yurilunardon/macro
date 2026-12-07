import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Switch, TextInput, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { DatePicker } from '@/components/date-picker';
import { ActionRow, ListGroup, Row, SectionFooter, SectionTitle } from '@/components/card';
import { Chip, FieldRow } from '@/components/form';
import { Icon } from '@/components/icon';
import { MenuButton } from '@/components/menu-button';
import { StepButton } from '@/components/stepper';
import { TimePicker } from '@/components/time-picker';
import { WeekdayPicker } from '@/components/weekday-picker';
import { Spacing } from '@/constants/theme';
import { useLiveQuery } from '@/db/live';
import { supplementSeed } from '@/hooks/supplement-seed';
import { addSupplement, deleteSupplement, getPackages, getSpending, getSupplement, updateSupplement } from '@/db/supplements';
import { useTheme } from '@/hooks/use-theme';
import { useToday } from '@/hooks/use-today';
import { parseTimeKey, timeKey } from '@/lib/calendar';
import { formatShortDate, monthOf, monthRange, type DateKey } from '@/lib/dates';
import { countLabel, formatNumber, numberToInput, parseDecimal } from '@/lib/format';
import {
  costPerDose,
  DOSE_UNITS,
  formatDose,
  formatEuro,
  SCHEDULES,
  SUPPLEMENT_PRESETS,
  type DoseUnit,
  type Supplement,
  type SupplementSchedule,
} from '@/lib/supplements';
import { haptics } from '@/services/haptics';
import { ensureNotificationPermission } from '@/services/reminders';
import { deleteWithUndo } from '@/services/undo';

/** A supplement: what, how much and when, the usual package with its price, and what is left. */
export default function SupplementScreen() {
  const db = useSQLiteContext();
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const [supplement, setSupplement] = useState<Supplement | null | undefined>(() => (id ? supplementSeed.get(Number(id)) : null));

  useEffect(() => {
    if (!id || supplement?.id === Number(id)) return;
    let cancelled = false;
    void getSupplement(db, Number(id)).then((s) => {
      if (!cancelled) setSupplement(s);
    });
    return () => {
      cancelled = true;
    };
  }, [db, id, supplement]);

  if (supplement === undefined) {
    return (
      <View style={[styles.center, { backgroundColor: theme.background }]}>
        <ActivityIndicator />
      </View>
    );
  }
  return <SupplementForm supplement={supplement} />;
}

function unitLabel(unit: DoseUnit, amount: number): string {
  const names = DOSE_UNITS.find((u) => u.key === unit) ?? DOSE_UNITS[0];
  return amount === 1 ? names.one : names.many;
}

function SupplementForm({ supplement }: { supplement: Supplement | null }) {
  const db = useSQLiteContext();
  const router = useRouter();
  const theme = useTheme();
  const today = useToday();

  const [name, setName] = useState(supplement?.name ?? '');
  const [dose, setDose] = useState(numberToInput(supplement?.dose ?? null, 2));
  const [unit, setUnit] = useState<DoseUnit>(supplement?.unit ?? 'g');
  const [times, setTimes] = useState<string[]>(supplement && supplement.times.length > 0 ? supplement.times : ['08:00']);
  const [schedule, setSchedule] = useState<SupplementSchedule>(supplement?.schedule ?? 'daily');
  const [weekdays, setWeekdays] = useState<number[]>(supplement?.weekdays ?? []);
  const [everyDays, setEveryDays] = useState(supplement?.everyDays ?? 2);
  const [onceOn, setOnceOn] = useState<DateKey>(supplement?.onceOn ?? today);
  const [remind, setRemind] = useState(supplement?.remind ?? true);
  // Name, dose, how often and when: the rest stays out of the way until wanted.
  const [details, setDetails] = useState(false);
  // What a dose brings, for one that is also food: ticked, it goes in the diary with these.
  const n = supplement?.nutrition ?? null;
  const [kcal, setKcal] = useState(n ? numberToInput(n.kcal, 0) : '');
  const [protein, setProtein] = useState(n ? numberToInput(n.protein, 1) : '');
  const [carbs, setCarbs] = useState(n ? numberToInput(n.carbs, 1) : '');
  const [fat, setFat] = useState(n ? numberToInput(n.fat, 1) : '');
  const [contents, setContents] = useState(supplement?.contents ?? '');
  const [note, setNote] = useState(supplement?.note ?? '');
  const [packageAmount, setPackageAmount] = useState(numberToInput(supplement?.packageAmount ?? null, 2));
  // Prices keep their cents: 24,90, not 24,9.
  const [packagePrice, setPackagePrice] = useState(
    supplement?.packagePrice == null ? '' : supplement.packagePrice.toFixed(2).replace('.', ','),
  );

  const doseValue = parseDecimal(dose);
  const amountValue = packageAmount.trim() === '' ? null : parseDecimal(packageAmount);
  const priceValue = packagePrice.trim() === '' ? null : parseDecimal(packagePrice);
  const valid =
    name.trim() !== '' &&
    doseValue !== null &&
    doseValue > 0 &&
    (packageAmount.trim() === '' || (amountValue !== null && amountValue > 0)) &&
    (packagePrice.trim() === '' || (priceValue !== null && priceValue >= 0)) &&
    (schedule !== 'weekdays' || weekdays.length > 0);
  const num = (text: string) => (text.trim() === '' ? 0 : (parseDecimal(text) ?? 0));
  const nutritionValue = num(kcal) > 0 || num(protein) > 0 ? { kcal: num(kcal), protein: num(protein), carbs: num(carbs), fat: num(fat) } : null;
  const each = doseValue ? costPerDose({ dose: doseValue, packageAmount: amountValue, packagePrice: priceValue }) : null;

  // What this one cost this month, dose by dose, and its packages one after the other.
  const month = monthRange(monthOf(today));
  const { data: spending } = useLiveQuery(
    `supplement-spending:${supplement?.id ?? 'new'}:${today}`,
    async (database) => {
      if (!supplement) return null;
      const [packages, spent] = await Promise.all([getPackages(database, supplement.id), getSpending(database, month.from, today)]);
      return { packages: [...packages].reverse(), month: spent.get(supplement.id) ?? { spent: 0, doses: 0 } };
    },
    ['calendar'],
  );

  const applyPreset = (preset: (typeof SUPPLEMENT_PRESETS)[number]) => {
    haptics.selection();
    setName(preset.name);
    setDose(numberToInput(preset.dose, 2));
    setUnit(preset.unit);
    setSchedule(preset.schedule);
    // A protein powder is food: a usual scoop of whey to start from, to correct with the label.
    if (preset.name === 'Proteine in polvere' && kcal === '' && protein === '') {
      setKcal('120');
      setProtein('24');
      setCarbs('2');
      setFat('2');
    }
  };

  const save = async () => {
    if (!valid || doseValue === null) return;
    const input = {
      name,
      dose: doseValue,
      unit,
      schedule,
      weekdays: schedule === 'weekdays' ? weekdays : [],
      everyDays: schedule === 'every' ? everyDays : null,
      onceOn: schedule === 'once' ? onceOn : null,
      times: schedule === 'asNeeded' ? [] : times,
      remind: schedule !== 'asNeeded' && remind,
      contents,
      note,
      packageAmount: amountValue,
      packagePrice: priceValue,
      nutrition: nutritionValue,
    };
    if (supplement) await updateSupplement(db, supplement.id, input, today);
    else await addSupplement(db, input, today);
    haptics.success();
    router.back();
    // The reminder is on from the start: ask once to send it.
    if (schedule !== 'asNeeded' && remind && Platform.OS === 'ios') void ensureNotificationPermission().catch(() => {});
  };

  const remove = () => {
    if (!supplement) return;
    router.back();
    deleteWithUndo({ key: `supplement:${supplement.id}`, title: `${supplement.name} eliminato`, run: () => deleteSupplement(db, supplement.id) });
  };


  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
      automaticallyAdjustKeyboardInsets>
      <Stack.Screen options={{ title: supplement ? supplement.name : 'Nuovo integratore' }} />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button icon="xmark" accessibilityLabel="Annulla" onPress={() => router.back()} />
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button icon="checkmark" variant="prominent" accessibilityLabel="Salva" disabled={!valid} onPress={() => void save()} />
      </Stack.Toolbar>

      {!supplement ? (
        <View style={styles.presets}>
          {SUPPLEMENT_PRESETS.map((p) => (
            <Chip key={p.name} label={p.name} selected={name === p.name} onPress={() => applyPreset(p)} />
          ))}
        </View>
      ) : null}

      <ListGroup>
        <FieldRow label="Nome" value={name} onChangeText={setName} placeholder="Es. Creatina" autoCapitalize="sentences" />
        <View style={styles.row}>
          <AppText style={styles.flex}>Dose</AppText>
          <FieldInline value={dose} onChangeText={setDose} invalid={dose !== '' && (doseValue === null || doseValue <= 0)} />
          <MenuButton
            icon="scalemass"
            accessibilityLabel="Unità"
            groups={[
              {
                actions: DOSE_UNITS.map((u) => ({
                  label: u.many,
                  checked: u.key === unit,
                  onPress: () => setUnit(u.key),
                })),
              },
            ]}>
            <View style={styles.pick}>
              <AppText tone="accent">{unitLabel(unit, doseValue ?? 2)}</AppText>
              <Icon name="chevron.up.chevron.down" size={12} tone="accent" />
            </View>
          </MenuButton>
        </View>
      </ListGroup>

      <SectionTitle>Quando</SectionTitle>
      <ListGroup>
        <Row
          title="Ogni quanto"
          chevron={false}
          detail={
            <MenuButton
              icon="calendar"
              accessibilityLabel="Ogni quanto si prende"
              groups={[
                {
                  actions: SCHEDULES.map((s) => ({
                    label: s.label,
                    checked: s.key === schedule,
                    onPress: () => setSchedule(s.key),
                  })),
                },
              ]}>
              <View style={styles.pick}>
                <AppText tone="accent" numberOfLines={1}>
                  {SCHEDULES.find((s) => s.key === schedule)?.label}
                </AppText>
                <Icon name="chevron.up.chevron.down" size={12} tone="accent" />
              </View>
            </MenuButton>
          }
        />
        {schedule === 'weekdays' ? <WeekdayPicker value={weekdays} onChange={setWeekdays} /> : null}
        {schedule === 'every' ? (
          <View style={styles.row}>
            <AppText style={styles.flex}>Ogni</AppText>
            <StepButton symbol="minus" label="Un giorno in meno" disabled={everyDays <= 2} onPress={() => setEveryDays(Math.max(2, everyDays - 1))} />
            <AppText variant="headline" numeric style={styles.count}>
              {everyDays}
            </AppText>
            <StepButton symbol="plus" label="Un giorno in più" disabled={everyDays >= 30} onPress={() => setEveryDays(Math.min(30, everyDays + 1))} />
            <AppText tone="textSecondary">giorni</AppText>
          </View>
        ) : null}
        {schedule === 'once' ? <Row title="Giorno" chevron={false} detail={<DatePicker value={onceOn} onChange={setOnceOn} accessibilityLabel="Giorno" />} /> : null}
        {schedule !== 'asNeeded'
          ? times.map((time, index) => (
              <Row
                key={index}
                title={times.length > 1 ? `Ora ${index + 1}` : 'Ora'}
                chevron={false}
                detail={
                  <View style={styles.time}>
                    <TimePicker
                      {...parseTimeKey(time)}
                      accessibilityLabel={`Ora ${index + 1}`}
                      onChange={(t) => setTimes(times.map((x, i) => (i === index ? timeKey(t.hour, t.minute) : x)))}
                    />
                    {times.length > 1 ? <StepButton symbol="minus" label={`Elimina ora ${index + 1}`} onPress={() => setTimes(times.filter((_, i) => i !== index))} /> : null}
                  </View>
                }
              />
            ))
          : null}
        {schedule !== 'asNeeded' && times.length < 4 ? <ActionRow label="Aggiungi un’altra ora" symbol="plus" onPress={() => setTimes([...times, nextTime(times)])} /> : null}
        {schedule !== 'asNeeded' ? (
          <Row
            title="Ricordamelo"
            chevron={false}
            detail={<Switch value={remind} onValueChange={setRemind} trackColor={{ true: theme.accent }} accessibilityLabel="Ricordamelo" />}
          />
        ) : null}
      </ListGroup>
      <SectionFooter>
        {schedule === 'asNeeded'
          ? 'Lo segni quando lo prendi: tieni premuta un’ora nel calendario.'
          : schedule === 'active'
            ? 'Nei giorni con un allenamento o un’attività in calendario.'
            : remind
              ? `Alle ${times[0]}. Se non l’hai preso, di nuovo la sera.`
              : 'Lo trovi nel calendario, senza notifica.'}
      </SectionFooter>

      <SectionTitle>Se è anche cibo</SectionTitle>
      <ListGroup>
        <FieldRow label="Calorie" value={kcal} onChangeText={setKcal} placeholder="0" suffix="kcal" numeric />
        <FieldRow label="Proteine" value={protein} onChangeText={setProtein} placeholder="0" suffix="g" numeric />
        <FieldRow label="Carboidrati" value={carbs} onChangeText={setCarbs} placeholder="0" suffix="g" numeric />
        <FieldRow label="Grassi" value={fat} onChangeText={setFat} placeholder="0" suffix="g" numeric />
      </ListGroup>
      <SectionFooter>
        {nutritionValue
          ? `Per dose. Quando lo spunti va anche nel diario, nel pasto di quell’ora: ${formatNumber(nutritionValue.kcal, 0)} kcal e ${formatNumber(nutritionValue.protein, 1)} g di proteine.`
          : 'Per proteine in polvere, bevande e barrette: scrivi cosa porta una dose (dall’etichetta) e quando lo spunti va anche nel diario.'}
      </SectionFooter>

      <ListGroup style={styles.details}>
        <Row title="Dettagli" subtitle={details ? undefined : 'Nota, confezione, spesa'} detail={<Icon name={details ? 'chevron.up' : 'chevron.down'} size={14} tone="textSecondary" />} chevron={false} onPress={() => setDetails(!details)} />
      </ListGroup>

      {details ? (
      <>
      <SectionTitle>Come prenderlo</SectionTitle>
      <ListGroup>
        <FieldRow label="Contiene" value={contents} onChangeText={setContents} placeholder="Es. 100 µg D3" autoCapitalize="none" />
        <FieldRow label="Nota" value={note} onChangeText={setNote} placeholder="Es. con un pasto" autoCapitalize="sentences" />
      </ListGroup>

      <SectionTitle>Confezione</SectionTitle>
      <ListGroup>
        <FieldRow
          label="Contiene"
          value={packageAmount}
          onChangeText={setPackageAmount}
          placeholder="Es. 500"
          suffix={unitLabel(unit, 2)}
          numeric
          invalid={packageAmount.trim() !== '' && (amountValue === null || amountValue <= 0)}
        />
        <FieldRow
          label="Prezzo"
          value={packagePrice}
          onChangeText={setPackagePrice}
          placeholder="Es. 24,90"
          suffix="€"
          numeric
          invalid={packagePrice.trim() !== '' && priceValue === null}
        />
      </ListGroup>
      <SectionFooter>
        {each !== null
          ? `${formatEuro(each)} a dose${schedule === 'daily' ? ` · circa ${formatEuro(each * times.length * 30)} al mese` : ''}.`
          : 'Con quantità e prezzo sai quanto costa ogni dose e quanto spendi al mese.'}
      </SectionFooter>

      {supplement && spending ? (
        <>
          <SectionTitle>Spesa</SectionTitle>
          <ListGroup>
            <Row
              title="Questo mese"
              subtitle={countLabel(spending.month.doses, 'dose presa', 'dosi prese')}
              chevron={false}
              detail={<AppText tone="textSecondary" numeric>{formatEuro(spending.month.spent)}</AppText>}
            />
            {spending.packages.map((p, i) => (
              <Row
                key={p.from}
                icon={<Icon name={i === 0 ? 'shippingbox.fill' : 'shippingbox'} size={18} tone={i === 0 ? 'accent' : 'textSecondary'} />}
                title={i === 0 ? `In uso dal ${formatShortDate(p.from)}` : `Dal ${formatShortDate(p.from)}`}
                subtitle={formatDose(p.amount, unit)}
                chevron={false}
                detail={<AppText tone="textSecondary" numeric>{formatEuro(p.price)}</AppText>}
              />
            ))}
          </ListGroup>
          <SectionFooter>Ogni dose spuntata costa quanto la confezione in uso quel giorno. Quando ne arriva una nuova, scrivi sopra quanto contiene e quanto costa: vale da oggi, le dosi di prima restano al prezzo di prima.</SectionFooter>
        </>
      ) : null}
      </>
      ) : null}

      {supplement ? (
        <View style={styles.actions}>
          <Button title="Elimina integratore" variant="destructive" onPress={remove} />
        </View>
      ) : null}
    </ScrollView>
  );
}

/** The time offered for one more dose: some hours after the last, within the day. */
function nextTime(times: readonly string[]): string {
  const last = parseTimeKey(times[times.length - 1] ?? '08:00');
  return timeKey(Math.min(last.hour + 6, 23), last.minute);
}

/** The amount, typed in the row before its unit. */
function FieldInline({ value, onChangeText, invalid }: { value: string; onChangeText: (text: string) => void; invalid: boolean }) {
  const theme = useTheme();
  return (
    <TextInput
      value={value}
      onChangeText={onChangeText}
      placeholder="5"
      placeholderTextColor={theme.textTertiary}
      keyboardType="decimal-pad"
      inputAccessoryViewButtonLabel="Fine"
      accessibilityLabel="Dose"
      style={[styles.inline, { color: invalid ? theme.danger : theme.text }]}
    />
  );
}

const styles = StyleSheet.create({
  time: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  details: { marginTop: Spacing.lg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: Spacing.lg, paddingBottom: Spacing.xxl * 2 },
  flex: { flex: 1 },
  presets: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, marginBottom: Spacing.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, minHeight: 52, paddingLeft: Spacing.lg, paddingRight: Spacing.lg },
  inline: { minWidth: 64, fontSize: 17, textAlign: 'right', paddingVertical: Spacing.md, fontVariant: ['tabular-nums'] },
  count: { minWidth: 32, textAlign: 'center' },
  pick: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, maxWidth: 220 },
  actions: { paddingTop: Spacing.xl },
});
