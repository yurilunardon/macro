import { Link, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { memo, useEffect, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import Animated, { Easing, FadeIn, FadeOut, LinearTransition, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

import { getDayPlan, setDayType } from '@/db/days';
import { copyEntry, copyMeal, deleteEntry, deleteMealEntries, getEntriesForDate, moveEntry, type Entry } from '@/db/entries';
import { prefetch, useLiveQuery } from '@/db/live';
import { recentFoodsScreen } from '@/db/screens';
import { saveMealFromDiary } from '@/db/saved-meals';
import { getDoseChanges, getDoseTimes, getSupplements, setDoseSkipped, setDoseTaken } from '@/db/supplements';
import { Radius, Spacing } from '@/constants/theme';
import { useActivityColors } from '@/hooks/use-activity-colors';
import { useTheme } from '@/hooks/use-theme';
import { addDays, daysBetween, formatDaySubtitle, formatDayTitle, formatLongDate, type DateKey } from '@/lib/dates';
import { countLabel, formatKcal, formatNumber } from '@/lib/format';
import type { DayType } from '@/lib/goals';
import { sameProduct } from '@/lib/links';
import { MEALS, mealForClock, mealForTime, mealLabel, type MealKey } from '@/lib/meals';
import { buildDay, DEFAULT_WEIGH_IN, isoAt, type DayEntry } from '@/lib/plan';
import { formatDose, supplementSymbol } from '@/lib/supplements';
import { sumNutrients } from '@/lib/nutrition';
import { QUICK_ADD_NAME } from '@/lib/quick-add';
import { CLEAR_MS, setDrainingDay } from '@/services/draining-day';
import { haptics } from '@/services/haptics';
import { deleteWithUndo, usePendingDeletes } from '@/services/undo';

import { AppText } from './app-text';
import { Card, ListGroup } from './card';
import type { DayPageProps as PagerProps } from './day-pager';
import { Icon } from './icon';
import { openCoach } from './coach-cards';
import { MenuButton } from './menu-button';
import { SMOOTH_MS } from './motion';
import { GlowCard } from './glow-card';
import { MacroBars, NUTRIENT_LABELS } from './nutrient-grid';
import { CalorieRing, DayRings, useCountedNumber, useRingColor } from './progress';
import { confirmDestructive } from './prompt';
import { SwipeToDelete } from './swipe-to-delete';
import { toast } from './toast';

const FADE_IN = FadeIn.duration(180);
// A short eased resize, no spring: the meals below must not bounce up and down.
const MEAL_LAYOUT = LinearTransition.duration(220).easing(Easing.out(Easing.cubic));
const ENTRY_OUT = FadeOut.duration(150);
/**
 * A dose taken at another meal: ticked where it is first, then it leaves its old place as its meal
 * closes the gap, and shows up in the new one once that has made room.
 */
const DOSE_OUT = FadeOut.duration(200);
const DOSE_IN = FadeIn.duration(260).delay(200);
/** How long the tick is seen where it was before the dose goes to the meal it was taken at. */
const TICK_SEEN_MS = 420;
/** "a pranzo": the meal in the middle of a sentence. */
const AT_MEAL: Record<MealKey, string> = { breakfast: 'a colazione', lunch: 'a pranzo', dinner: 'a cena', snack: 'negli spuntini' };
// What sits on the right of a meal's name when it fills or empties, fading where it is.
const MEAL_TOTAL_IN = FadeIn.duration(220).delay(120);
const MEAL_TOTAL_OUT = FadeOut.duration(180);
// While the day is emptied, the rows below wait for the one leaving to be gone before moving up:
// together they would slide over it as it fades.
const DRAIN_LAYOUT = LinearTransition.duration(240).delay(120).easing(Easing.inOut(Easing.cubic));

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** "120 g · Barilla", or for a quick entry just that it was typed by hand. */
function entryDetail(entry: Entry): string | null {
  if (entry.quick) return entry.name === QUICK_ADD_NAME ? null : QUICK_ADD_NAME;
  return [`${formatNumber(entry.quantity, 1)} ${entry.unit}`, entry.brand].filter(Boolean).join(' · ');
}

/**
 * Only the day on screen gets menus, swipe actions and context menus (`interactive`). The days
 * around it are drawn ahead as the same layout without them, so they cost little to keep ready
 * and nothing moves when a day becomes the current one.
 */
type DayPageProps = PagerProps & {
  date: DateKey;
  today: DateKey;
  /** Scrolls the screen back up to the day's ring; resolved once there. */
  scrollToTop?: () => Promise<void>;
};

/**
 * One day of the food diary, read top to bottom as a list in Settings or Health: the date with
 * the kind of day, what is left of the day's calories and macros, then each meal as a section,
 * its name and calories as the header and the foods in a card under it. The macros of each food
 * are one tap away, on the food, instead of coloured numbers on every line.
 */
export const DayPage = memo(function DayPage({ date, today, interactive, onReady, scrollToTop }: DayPageProps) {
  const db = useSQLiteContext();
  const router = useRouter();
  const theme = useTheme();
  const activityColors = useActivityColors();
  const hidden = usePendingDeletes();

  const { data } = useLiveQuery(
    `diary:${date}`,
    async (database) => {
      const [entries, yesterday, plan, supplements, taken, changes] = await Promise.all([
        getEntriesForDate(database, date),
        getEntriesForDate(database, addDays(date, -1)),
        getDayPlan(database, date),
        getSupplements(database),
        getDoseTimes(database, date),
        getDoseChanges(database, date, date),
      ]);
      // The day's doses, each in the meal of its time: what was taken where it was taken, the rest
      // until the day is over. A training day by the diary stands for the calendar's busy days.
      const doses = buildDay({
        date,
        supplements,
        taken,
        changes,
        active: new Set(plan.dayType === 'training' ? [date] : []),
        weighIn: { ...DEFAULT_WEIGH_IN, enabled: false },
        weight: null,
      })
        .flatMap((e) => (e.kind === 'supplement' && !e.skipped && (e.done || date >= today) ? [e] : []))
        // A shake taken is already in the meal as a food, with its calories: once is enough.
        .filter((d) => !d.done || !entries.some((e) => sameProduct(d.supplement.name, e.name)));
      return {
        entries,
        yesterdayMeals: new Set(yesterday.map((e) => e.meal)),
        plan,
        doses,
      };
    },
    ['food', 'settings', 'calendar'],
  );
  const loaded = data !== undefined;
  // The doses that just changed meal (taken at another one): only they fade in where they land; the
  // others appear with the page, as they always did.
  const [doseMeals, setDoseMeals] = useState<{ from: typeof data; moved: ReadonlySet<string> }>({ from: data, moved: new Set() });
  if (doseMeals.from !== data) {
    const before = new Map((doseMeals.from?.doses ?? []).map((d) => [d.key, mealForClock(d.at)]));
    const moved = new Set((data?.doses ?? []).filter((d) => before.has(d.key) && before.get(d.key) !== mealForClock(d.at)).map((d) => d.key));
    setDoseMeals({ from: data, moved });
  }
  // A tick shows at once, before the day is read again: what the tap set, as long as the stored
  // dose is still the one it was tapped from. Once it has caught up the tick is forgotten.
  const [ticks, setTicks] = useState<ReadonlyMap<string, { done: boolean; from: boolean }>>(new Map());
  const caught = [...ticks.keys()].filter((key) => data?.doses.find((d) => d.key === key)?.done !== ticks.get(key)?.from);
  if (data && caught.length > 0) {
    const kept = new Map(ticks);
    for (const key of caught) kept.delete(key);
    setTicks(kept);
  }
  // Read through a ref, so a new callback from the screen does not redraw the page.
  const readyRef = useRef(onReady);
  useEffect(() => {
    readyRef.current = onReady;
  });
  useEffect(() => {
    if (loaded) readyRef.current?.(date);
  }, [loaded, date]);

  // The foods already taken away while the day is being emptied: only from the day as it was read
  // then, so once it is read again without them nothing is left to hide, or to flash back.
  const [cleared, setCleared] = useState<{ from: typeof data; ids: ReadonlySet<number> } | null>(null);
  const gone = cleared && cleared.from === data ? cleared.ids : null;
  const entries = (data?.entries ?? []).filter((e) => !hidden.has(`entry:${e.id}`) && !gone?.has(e.id));
  const totals = sumNutrients(entries.map((e) => e.totals));
  // From the first food taken away the ring and bars head for empty all at once, slowly.
  const draining = gone !== null;
  const shownTotals = draining ? sumNutrients([]) : totals;
  // The day on screen moves slowly and evenly, its number counting along; only the ones kept ready beside it do not need to.
  const slowMs = draining ? CLEAR_MS : interactive ? SMOOTH_MS : undefined;
  // What is left, beside the rings, in the calorie ring's colour at this point of the day.
  const eatenColor = useRingColor(shownTotals.kcal, data?.plan.targets.kcal ?? 0);
  const targets = data?.plan.targets;
  // From today things are copied to tomorrow (to plan ahead), from any other day to today.
  const copyTarget = date === today ? { date: addDays(today, 1), label: 'domani' } : { date: today, label: 'oggi' };

  const removeEntry = (entry: Entry) =>
    deleteWithUndo({ key: `entry:${entry.id}`, title: `${entry.name} eliminato`, run: () => deleteEntry(db, entry.id) });

  const copied = (count: number, where: string) => {
    haptics.success();
    toast.show(`${countLabel(count, 'alimento copiato', 'alimenti copiati')} ${where}`, 'doc.on.doc.fill');
  };

  const copyFromYesterday = async (meal: MealKey) => {
    const count = await copyMeal(db, { date: addDays(date, -1), meal }, { date, meal });
    if (count > 0) copied(count, 'da ieri');
  };

  const saveAsMeal = (meal: MealKey, count: number) =>
    Alert.prompt(
      'Salva come pasto',
      countLabel(count, 'alimento', 'alimenti'),
      [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Salva',
          onPress: async (name?: string) => {
            const trimmed = (name ?? '').trim();
            if (trimmed === '') return;
            await saveMealFromDiary(db, { date, meal, name: trimmed });
            haptics.success();
            toast.show(`${trimmed} salvato`, 'bookmark.fill');
          },
        },
      ],
      'plain-text',
      `${mealLabel(meal)} tipo`,
    );

  const clearMeal = async (meal: MealKey, count: number, kcal: number) => {
    const ok = await confirmDestructive({
      title: `Svuotare ${mealLabel(meal).toLowerCase()}?`,
      message: `${countLabel(count, 'alimento', 'alimenti')}, ${formatKcal(kcal)} kcal.`,
      action: 'Svuota',
    });
    if (ok) await deleteMealEntries(db, date, meal);
  };

  // At the foot of the day, out of the way: rarely wanted, and never by accident.
  const clearDay = async () => {
    const ok = await confirmDestructive({
      title: `Svuotare ${formatDayTitle(date, today).toLowerCase()}?`,
      message: `${countLabel(entries.length, 'alimento', 'alimenti')}, ${formatKcal(totals.kcal)} kcal.`,
      action: 'Svuota',
    });
    if (!ok) return;
    // Up to the ring first, then the foods leave one by one from the top, as the ring empties.
    await scrollToTop?.();
    const order = MEALS.flatMap((m) => entries.filter((e) => e.meal === m.key));
    const step = CLEAR_MS / order.length;
    const ids = new Set<number>();
    setDrainingDay(date);
    for (const [index, entry] of order.entries()) {
      ids.add(entry.id);
      setCleared({ from: data, ids: new Set(ids) });
      // A soft tick now and then, not a buzz: one every few foods on a full day.
      if (index % Math.ceil(order.length / 6) === 0) haptics.selection();
      await wait(step);
    }
    await Promise.all(MEALS.map((m) => deleteMealEntries(db, date, m.key)));
    setDrainingDay(null);
    haptics.success();
  };

  const toggleDose = async (dose: SupplementDose) => {
    haptics.selection();
    const mark = (done: boolean) => setTicks((now) => new Map(now).set(dose.key, { done, from: dose.done }));
    const take = (at: string) => setDoseTaken(db, dose.supplement.id, date, dose.index, true, at);
    if (dose.done) {
      mark(false);
      await setDoseTaken(db, dose.supplement.id, date, dose.index, false, undefined);
      return;
    }
    const now = new Date();
    const planned = mealForClock(dose.planned);
    // Taken today at another meal than planned (round 23, option C): when, in two buttons. "Adesso"
    // moves it to this meal, once its tick has been seen where it is; the planned time leaves it there.
    if (date === today && mealForTime(now) !== planned) {
      Alert.alert(`Presa adesso, ${AT_MEAL[mealForTime(now)]}?`, `In programma era ${AT_MEAL[planned]}, alle ${dose.planned}.`, [
        {
          text: `Alle ${dose.planned}`,
          onPress: () => {
            mark(true);
            void take(isoAt(date, dose.planned));
          },
        },
        {
          text: 'Adesso',
          isPreferred: true,
          onPress: async () => {
            mark(true);
            await wait(TICK_SEEN_MS);
            await take(now.toISOString());
          },
        },
      ]);
      return;
    }
    mark(true);
    await take(date === today ? now.toISOString() : isoAt(date, dose.planned));
  };

  // Swiped from the right: a dose taken is unticked and stays; one still to take is skipped for the
  // day and goes, hidden at once rather than when the list has read it again.
  const [skipping, setSkipping] = useState<ReadonlySet<string>>(new Set());
  const untickDose = async (dose: SupplementDose) => {
    setTicks((now) => new Map(now).set(dose.key, { done: false, from: dose.done }));
    await setDoseTaken(db, dose.supplement.id, date, dose.index, false, undefined);
  };
  const skipDose = async (dose: SupplementDose) => {
    setSkipping((now) => new Set(now).add(dose.key));
    await setDoseSkipped(db, dose.supplement.id, date, dose.index, true);
    toast.show(`${dose.supplement.name} saltato`, 'forward.fill', {
      label: 'Annulla',
      onPress: () => {
        void setDoseSkipped(db, dose.supplement.id, date, dose.index, false).then(() =>
          setSkipping((now) => {
            const next = new Set(now);
            next.delete(dose.key);
            return next;
          }),
        );
      },
    });
  };

  const copyEntryTo = async (entry: Entry) => {
    await copyEntry(db, entry.id, copyTarget.date);
    haptics.success();
    toast.show(`Copiato in ${copyTarget.label}`, 'doc.on.doc.fill');
  };

  const moveEntryTo = async (entry: Entry, meal: MealKey) => {
    await moveEntry(db, entry.id, meal);
    haptics.success();
    toast.show(`Spostato in ${mealLabel(meal)}`, 'arrow.up.arrow.down');
  };

  // Picking the type the schedule already gives clears the manual choice.
  const changeDayType = (type: DayType) => {
    if (type === data?.plan.dayType) return;
    haptics.selection();
    void setDayType(db, date, type === data?.plan.scheduledType ? null : type);
  };

  // With the movement counted, the kind of day no longer sets the targets: no menu for it.
  const dayType = data?.plan.movement ? null : (data?.plan.dayType ?? null);
  // "Oggi", "Ieri", "Domani", or how far away: the week strip above already marks today.
  const relative = Math.abs(daysBetween(today, date)) <= 1 ? formatDayTitle(date, today) : formatDaySubtitle(date, today);

  // The date belongs to the page, as in Calendar: dragging, the days on either side come in with
  // theirs. The kind of day sits beside it, since it sets the day's goals.
  const heading = (
    <View style={styles.heading}>
      <View style={styles.flex}>
        <AppText variant="headline" numberOfLines={1}>
          {formatLongDate(date)}
        </AppText>
        <AppText variant="subhead" tone="textSecondary" numberOfLines={1}>
          {relative}
        </AppText>
      </View>
      {dayType ? (
        <MenuButton
          inert={!interactive}
          icon={dayType === 'training' ? 'figure.strengthtraining.traditional' : 'bed.double.fill'}
          title={dayType === 'training' ? 'Allenamento' : 'Riposo'}
          accessibilityLabel="Tipo di giorno: cambia gli obiettivi"
          groups={[
            {
              title: 'Obiettivi del giorno',
              actions: [
                {
                  label: 'Allenamento',
                  icon: 'figure.strengthtraining.traditional',
                  checked: dayType === 'training',
                  onPress: () => changeDayType('training'),
                },
                { label: 'Riposo', icon: 'bed.double.fill', checked: dayType === 'rest', onPress: () => changeDayType('rest') },
              ],
            },
          ]}
        />
      ) : null}
    </View>
  );

  // Until its data is there the day shows only its date, then the rest fades in: never a
  // half-filled page.
  if (!data) {
    return (
      <View>
        {heading}
        <View style={styles.loading} />
      </View>
    );
  }

  return (
    <View>
      {heading}
      <Animated.View entering={FADE_IN}>
        {data.plan.isDefault ? (
          <Pressable onPress={() => router.navigate('/goals')} accessibilityRole="button">
            <Card style={[styles.banner, { backgroundColor: theme.accentSoft }]}>
              <Icon name="target" size={22} tone="accent" />
              <View style={styles.flex}>
                <AppText variant="headline">Imposta i tuoi obiettivi</AppText>
                <AppText variant="subhead" tone="textSecondary">
                  Calorie e macro da peso, altezza e attività.
                </AppText>
              </View>
              <Icon name="chevron.right" size={13} tone="textSecondary" weight="semibold" />
            </Card>
          </Pressable>
        ) : null}

        {/* Straight on the page, as the rings in Fitness: what is left of the day comes first. */}
        {data.plan.movement && targets ? (
          // Round 26, option A: the day in rings one inside the other, as in Fitness (calories outside,
          // the macros inside), what is left beside them, and the card lit by the food's green.
          <GlowCard color={theme.accent} style={styles.budgetCard}>
            <View style={styles.budgetRow}>
              <DayRings
                eaten={shownTotals.kcal}
                target={targets.kcal}
                macros={MACRO_KEYS.map((key) => ({ value: shownTotals[key], target: targets[key], color: theme[key] }))}
                size={136}
                slowMs={slowMs}
              />
              <View style={styles.budgetSide}>
                <View>
                  {/* Nothing eaten yet: the whole day ahead, in plain white, not the ring's alarm red. */}
                  <AppText numeric numberOfLines={1} style={[styles.leftNumber, { color: shownTotals.kcal < 1 ? theme.text : eatenColor }]}>
                    <CountedKcal value={Math.abs(targets.kcal - shownTotals.kcal)} ms={slowMs} />
                  </AppText>
                  <AppText variant="footnote" tone="textSecondary">
                    {shownTotals.kcal < 1 ? 'kcal da mangiare' : shownTotals.kcal > targets.kcal ? 'kcal in più' : 'kcal rimaste'}
                  </AppText>
                </View>
                <Pressable
                  onPress={() => router.push({ pathname: '/day-calories', params: { date } })}
                  accessibilityRole="button"
                  accessibilityHint="Mostra da dove arrivano le calorie del giorno"
                  hitSlop={4}
                  style={({ pressed }) => [styles.budgetLine, pressed && styles.pressed]}>
                  <AppText variant="footnote" tone="textSecondary" numeric>
                    <CountedKcal value={shownTotals.kcal} ms={slowMs} />
                    {` di ${formatKcal(targets.kcal)}`}
                  </AppText>
                  {data.plan.movement.total > 0 ? (
                    <View style={[styles.moveChip, { backgroundColor: `${activityColors.pink}26` }]}>
                      <AppText variant="caption" weight="700" numeric numberOfLines={1} style={{ color: activityColors.pink }}>
                        {`+${formatKcal(data.plan.movement.total)} ${data.plan.movement.items.length === 1 ? data.plan.movement.items[0].label.toLowerCase() : 'movimento'}`}
                      </AppText>
                    </View>
                  ) : null}
                </Pressable>
                <View style={styles.macroLines}>
                  {MACRO_KEYS.map((key) => (
                    <MacroLine
                      key={key}
                      label={NUTRIENT_LABELS[key]}
                      color={theme[key]}
                      value={shownTotals[key]}
                      target={targets[key]}
                      ms={slowMs}
                      onPress={() => router.push({ pathname: '/nutrients', params: { date, key } })}
                    />
                  ))}
                </View>
              </View>
            </View>
          </GlowCard>
        ) : (
          <View style={styles.summary}>
            <CalorieRing eaten={shownTotals.kcal} target={targets?.kcal ?? 0} slowMs={slowMs} />
            {targets ? (
              <MacroBars
                totals={shownTotals}
                targets={targets}
                slowMs={slowMs}
                onPress={(key) => router.push({ pathname: '/nutrients', params: { date, key } })}
              />
            ) : null}
          </View>
        )}

        {/*
          Each meal is one block, as in MyFitnessPal and FoodNoms: its name and calories at the
          top, the foods, and "Aggiungi alimento" at the bottom, so what is added plainly goes to
          that meal. Blocks are apart by a gap of the page, like groups in Settings.
        */}
        {MEALS.map((meal) => {
          const mealEntries = entries.filter((e) => e.meal === meal.key);
          const mealKcal = sumNutrients(mealEntries.map((e) => e.totals)).kcal;
          const count = mealEntries.length;
          const canCopy = count === 0 && data.yesterdayMeals.has(meal.key);
          const addRow = (pressed: boolean) => (
            <View style={[styles.addRow, pressed && { backgroundColor: theme.cardPressed }]}>
              <Icon name="plus.circle.fill" size={18} tone="accent" />
              <AppText variant="callout" tone="accent">
                Aggiungi alimento
              </AppText>
            </View>
          );
          return (
            // The block follows its content's size smoothly, and the ones below follow it.
            <Animated.View key={meal.key} layout={draining ? DRAIN_LAYOUT : MEAL_LAYOUT} style={styles.meal}>
              <ListGroup layout={draining ? DRAIN_LAYOUT : MEAL_LAYOUT}>
                <View style={[styles.mealHeader, count > 0 && styles.mealHeaderWithMenu]}>
                  <Icon name={meal.symbol} size={17} tone="textSecondary" />
                  {/* The meal is the section's title: heavier than the rows and a point over them, no more. */}
                  <AppText variant="headline" style={styles.flex} numberOfLines={1}>
                    {meal.label}
                  </AppText>
                  {/* It counts along with the ring; with the meal's last food it fades where it is. */}
                  {count > 0 ? (
                    <Animated.View entering={interactive ? MEAL_TOTAL_IN : undefined} exiting={interactive ? MEAL_TOTAL_OUT : undefined}>
                      <MealKcal value={mealKcal} ms={slowMs} />
                    </Animated.View>
                  ) : null}
                  {/* An empty meal that was there yesterday: one tap fills it the same way. */}
                  {canCopy ? (
                    <Animated.View entering={interactive ? MEAL_TOTAL_IN : undefined} exiting={interactive ? MEAL_TOTAL_OUT : undefined}>
                    <Pressable
                      disabled={!interactive}
                      onPress={() => void copyFromYesterday(meal.key)}
                      accessibilityRole="button"
                      accessibilityLabel={`Copia ${meal.label.toLowerCase()} da ieri`}
                      style={({ pressed }) => [styles.copy, { backgroundColor: theme.fill }, pressed && styles.pressed]}>
                      <Icon name="clock.arrow.circlepath" size={13} tone="textSecondary" />
                      <AppText variant="footnote" weight="600" tone="textSecondary">
                        Copia da ieri
                      </AppText>
                    </Pressable>
                    </Animated.View>
                  ) : null}
                  {count > 0 ? (
                    <Animated.View entering={interactive ? MEAL_TOTAL_IN : undefined} exiting={interactive ? MEAL_TOTAL_OUT : undefined}>
                    <MenuButton
                      inert={!interactive}
                      icon="ellipsis.circle"
                      accessibilityLabel={`Azioni per ${meal.label.toLowerCase()}`}
                      // What the row at the bottom does not: keep the meal for another day, or clear it.
                      groups={[
                        {
                          actions: [
                            {
                              label: 'Chiedi a Gemini',
                              icon: 'sparkles',
                              onPress: () =>
                                openCoach(router, {
                                  about: `${meal.label} di ${formatLongDate(date).toLowerCase()}`,
                                  context: mealEntries.map((e) => `${e.name} ${Math.round(e.totals.kcal)} kcal, P${Math.round(e.totals.protein)}`).join('; '),
                                }),
                            },
                            { label: 'Salva come pasto', icon: 'bookmark', onPress: () => saveAsMeal(meal.key, count) },
                            {
                              label: `Svuota ${meal.label.toLowerCase()}`,
                              icon: 'trash',
                              destructive: true,
                              onPress: () => void clearMeal(meal.key, count, mealKcal),
                            },
                          ],
                        },
                      ]}>
                      <View style={styles.headerButton}>
                        <Icon name="ellipsis.circle" size={22} tone="textSecondary" />
                      </View>
                    </MenuButton>
                    </Animated.View>
                  ) : null}
                </View>
                {mealEntries.map((entry) => {
                  const row = (pressed: boolean) => (
                    <View style={[styles.entry, pressed && { backgroundColor: theme.cardPressed }]}>
                      <View style={styles.entryText}>
                        <AppText variant="callout" numberOfLines={1}>{entry.name}</AppText>
                        {entryDetail(entry) ? (
                          <AppText variant="footnote" tone="textSecondary" numberOfLines={1}>
                            {entryDetail(entry)}
                          </AppText>
                        ) : null}
                      </View>
                      <Kcal value={entry.totals.kcal} />
                    </View>
                  );
                  if (!interactive) return <View key={entry.id}>{row(false)}</View>;
                  return (
                    // It fades as it leaves and the rows under it close the gap.
                    <Animated.View key={entry.id} exiting={ENTRY_OUT} layout={draining ? DRAIN_LAYOUT : MEAL_LAYOUT}>
                      <SwipeToDelete onDelete={() => removeEntry(entry)}>
                        <Link href={`/entry/${entry.id}`} asChild>
                          <Link.Trigger>
                            <Pressable
                              accessibilityRole="button"
                              accessibilityHint="Tocca per modificare, tieni premuto per altre azioni, scorri a sinistra per eliminare">
                              {({ pressed }) => row(pressed)}
                            </Pressable>
                          </Link.Trigger>
                          <Link.Menu>
                            <Link.MenuAction icon="pencil" onPress={() => router.push(`/entry/${entry.id}`)}>
                              {entry.quick ? 'Modifica' : 'Modifica quantità'}
                            </Link.MenuAction>
                            <Link.Menu title="Sposta in" icon="arrow.up.arrow.down">
                              {MEALS.filter((m) => m.key !== entry.meal).map((m) => (
                                <Link.MenuAction key={m.key} icon={m.symbol} onPress={() => void moveEntryTo(entry, m.key)}>
                                  {m.label}
                                </Link.MenuAction>
                              ))}
                            </Link.Menu>
                            <Link.MenuAction icon="doc.on.doc" onPress={() => void copyEntryTo(entry)}>
                              {`Copia in ${copyTarget.label}`}
                            </Link.MenuAction>
                            <Link.MenuAction icon="trash" destructive onPress={() => removeEntry(entry)}>
                              Elimina
                            </Link.MenuAction>
                          </Link.Menu>
                        </Link>
                      </SwipeToDelete>
                    </Animated.View>
                  );
                })}
                {/* The supplements of the meal's hours, from the calendar: ticked here, ticked there. */}
                {data.doses
                  .filter((d) => mealForClock(d.at) === meal.key && !skipping.has(d.key))
                  .map((dose) => {
                    const done = ticks.get(dose.key)?.done ?? dose.done;
                    const row = <DoseRow dose={dose} done={done} interactive={interactive} onToggle={() => void toggleDose(dose)} />;
                    return (
                      <Animated.View
                        key={dose.key}
                        entering={doseMeals.moved.has(dose.key) ? DOSE_IN : undefined}
                        exiting={DOSE_OUT}
                        layout={draining ? DRAIN_LAYOUT : MEAL_LAYOUT}>
                        {!interactive ? (
                          row
                        ) : done ? (
                          // Swiped from the right, as foods are deleted: a dose taken is unticked…
                          <SwipeToDelete key="done" label="Togli" icon="arrow.uturn.backward" tint={theme.textSecondary} stays onDelete={() => void untickDose(dose)}>
                            {row}
                          </SwipeToDelete>
                        ) : (
                          // …and one still to take is skipped for the day.
                          <SwipeToDelete key="todo" label="Salta" icon="forward.fill" tint={theme.warning} collapse={false} onDelete={() => void skipDose(dose)}>
                            {row}
                          </SwipeToDelete>
                        )}
                      </Animated.View>
                    );
                  })}
                {/* The sheet to add grows out of this row and shrinks back into it. */}
                {interactive ? (
                  <Animated.View key="add" layout={draining ? DRAIN_LAYOUT : MEAL_LAYOUT}>
                    <Link href={{ pathname: '/add', params: { meal: meal.key, date } }} asChild>
                      <Link.Trigger withAppleZoom>
                        {/* A plain style: Link's Slot drops a style given as a function. */}
                        <Pressable
                          onPressIn={() => void prefetch(db, recentFoodsScreen)}
                          accessibilityRole="button"
                          accessibilityLabel={`Aggiungi a ${meal.label.toLowerCase()}`}>
                          {({ pressed }) => addRow(pressed)}
                        </Pressable>
                      </Link.Trigger>
                    </Link>
                  </Animated.View>
                ) : (
                  <View key="add">{addRow(false)}</View>
                )}
              </ListGroup>
            </Animated.View>
          );
        })}
        {entries.length > 0 ? (
          <Pressable
            disabled={!interactive}
            onPress={() => void clearDay()}
            accessibilityRole="button"
            style={({ pressed }) => [styles.clearDay, pressed && styles.pressed]}>
            <AppText variant="subhead" tone="danger">
              Svuota giorno
            </AppText>
          </Pressable>
        ) : null}
      </Animated.View>
    </View>
  );
});

type SupplementDose = Extract<DayEntry, { kind: 'supplement' }>;

/**
 * A dose of a supplement among the foods of its meal: a circle to tick, as in the calendar, its
 * name and how much, and when it was taken or is meant to be.
 */
function DoseRow({ dose, done, interactive, onToggle }: { dose: SupplementDose; done: boolean; interactive: boolean; onToggle: () => void }) {
  const theme = useTheme();
  const s = dose.supplement;
  const when = done ? (dose.done ? `presa alle ${dose.at}` : 'presa adesso') : `alle ${dose.planned}`;
  return (
    <Pressable
      disabled={!interactive}
      onPress={onToggle}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: done }}
      accessibilityLabel={`${s.name}, ${formatDose(s.dose, s.unit)}, ${when}`}
      accessibilityHint="Segna l’integratore, anche nel calendario">
      {({ pressed }) => (
        <View style={[styles.entry, pressed && { backgroundColor: theme.cardPressed }]}>
          <DoseTick done={done} />
          <View style={styles.entryText}>
            <AppText variant="callout" numberOfLines={1} tone={done ? 'text' : 'textSecondary'}>
              {s.name}
            </AppText>
            <AppText variant="footnote" tone="textSecondary" numberOfLines={1}>
              {`${formatDose(s.dose, s.unit)} · ${when}`}
            </AppText>
          </View>
          <Icon name={supplementSymbol(s.unit)} size={15} tone="textTertiary" />
        </View>
      )}
    </Pressable>
  );
}

/** The circle of a dose: ticked, it fills from the middle with a small give, as in Reminders. */
function DoseTick({ done }: { done: boolean }) {
  const theme = useTheme();
  const fill = useSharedValue(done ? 1 : 0);
  useEffect(() => {
    fill.set(done ? withSpring(1, { damping: 14, stiffness: 320, mass: 0.6 }) : withTiming(0, { duration: 140 }));
  }, [done, fill]);
  const inside = useAnimatedStyle(() => ({ opacity: Math.min(1, fill.get() * 1.6), transform: [{ scale: 0.35 + 0.65 * fill.get() }] }));
  return (
    <View style={[styles.tick, { borderColor: done ? theme.accent : theme.textTertiary }]}>
      <Animated.View style={[styles.tickFill, { backgroundColor: theme.accent }, inside]}>
        <Icon name="checkmark" size={11} color={theme.onAccent} weight="bold" />
      </Animated.View>
    </View>
  );
}

const MACRO_KEYS = ['protein', 'carbs', 'fat'] as const;

/** A macro beside the rings: its name in its ring's colour, eaten / goal. Opens its foods. */
function MacroLine({ label, color, value, target, ms, onPress }: { label: string; color: string; value: number; target: number; ms?: number; onPress: () => void }) {
  const counted = useCountedNumber(value, ms);
  return (
    <Pressable
      onPress={onPress}
      hitSlop={{ top: 3, bottom: 3 }}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${Math.round(value)} su ${target} grammi`}
      accessibilityHint="Mostra da quali alimenti arrivano"
      style={({ pressed }) => [styles.macroLine, pressed && styles.pressed]}>
      <AppText variant="footnote" weight="700" numberOfLines={1} style={[styles.flex, { color }]}>
        {label}
      </AppText>
      <AppText variant="footnote" weight="700" numeric>
        {counted}
      </AppText>
      <AppText variant="footnote" tone="textSecondary" numeric>
        {` / ${target} g`}
      </AppText>
    </Pressable>
  );
}

/** Calories as a bare number that counts along with the ring, for inside a text. */
function CountedKcal({ value, ms }: { value: number; ms?: number }) {
  const counted = useCountedNumber(value, ms);
  return <>{formatKcal(counted)}</>;
}

/** A meal's calories, moving with the day's ring when a food comes or goes. */
function MealKcal({ value, ms }: { value: number; ms?: number }) {
  const counted = useCountedNumber(value, ms);
  return (
    <AppText variant="subhead" weight="600" tone="textSecondary" numeric>
      {formatKcal(counted)}
      <AppText variant="footnote" tone="textSecondary">
        {' kcal'}
      </AppText>
    </AppText>
  );
}

/** "435 kcal" on one line, the number leading. */
function Kcal({ value }: { value: number }) {
  return (
    <AppText variant="subhead" numeric tone="textSecondary">
      {formatKcal(value)}
      <AppText variant="footnote" tone="textSecondary">
        {' kcal'}
      </AppText>
    </AppText>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  loading: { minHeight: 700 },
  pressed: { opacity: 0.6 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingTop: Spacing.md, paddingBottom: Spacing.sm, minHeight: 64 },
  banner: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, marginBottom: Spacing.md },
  summary: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingVertical: Spacing.sm },
  budgetCard: { padding: Spacing.lg, marginBottom: Spacing.sm },
  budgetRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.lg },
  // Not flex 1 inside a column: on the phone that made blocks zero tall. Here the row gives the width.
  budgetSide: { flex: 1, gap: Spacing.sm },
  leftNumber: { fontSize: 32, lineHeight: 36, fontWeight: '800', letterSpacing: -0.6 },
  budgetLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  moveChip: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: Radius.pill },
  macroLines: { gap: 3 },
  macroLine: { flexDirection: 'row', alignItems: 'baseline' },
  meal: { marginTop: Spacing.lg },
  mealHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    minHeight: 48,
  },
  // The ⋯ is drawn in a 40-wide button: this puts it in line with the calories under it.
  mealHeaderWithMenu: { paddingRight: Spacing.sm },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingHorizontal: Spacing.lg, minHeight: 46 },
  entry: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
    minHeight: 50,
  },
  entryText: { flex: 1, gap: 1 },
  tick: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  tickFill: { position: 'absolute', top: -1.5, left: -1.5, right: -1.5, bottom: -1.5, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  clearDay: { alignSelf: 'center', paddingVertical: Spacing.md, paddingHorizontal: Spacing.lg, marginTop: Spacing.lg },
  headerButton: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' },
  copy: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.sm + 2,
    height: 28,
    borderRadius: 14,
    borderCurve: 'continuous',
  },
});
