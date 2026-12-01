import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { ActionRow, Card, ListGroup, SectionFooter, SectionTitle } from '@/components/card';
import { FieldRow } from '@/components/form';
import { MacroInline } from '@/components/nutrition';
import { choose, confirmDestructive, promptNumber } from '@/components/prompt';
import { ScreenScroll } from '@/components/screen';
import { SwipeToDelete } from '@/components/swipe-to-delete';
import { Spacing } from '@/constants/theme';
import { deleteRecipe, getRecipe, saveRecipe } from '@/db/recipes';
import { recipeDraft, useRecipeDraft } from '@/hooks/use-recipe-draft';
import { useTheme } from '@/hooks/use-theme';
import { formatKcal, formatNumber, numberToInput, parseDecimal } from '@/lib/format';
import { scaleNutrients, type Nutrients } from '@/lib/nutrition';
import { computeRecipe, COOKINGS, parseRecipeFields, type IngredientCooking } from '@/lib/recipes';
import { haptics } from '@/services/haptics';
import { deleteWithUndo } from '@/services/undo';

/**
 * Create or edit a recipe. Open it after `recipeDraft.start()` for a new recipe, or with an `id`
 * to edit one. Ingredients are picked in the "add food" modal, which writes to the same draft.
 */
export default function RecipeScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const parsedId = id ? Number(id) : NaN;
  const recipeId = Number.isInteger(parsedId) && parsedId > 0 ? parsedId : null;
  const db = useSQLiteContext();
  const draft = useRecipeDraft();
  const [loadedId, setLoadedId] = useState<number | null>(null);

  useEffect(() => {
    if (recipeId === null) return;
    let cancelled = false;
    void getRecipe(db, recipeId).then((recipe) => {
      if (cancelled || !recipe) return;
      recipeDraft.start({
        id: recipeId,
        name: recipe.food.name,
        cookedWeight: numberToInput(recipe.cookedWeight, 0),
        servings: numberToInput(recipe.servings, 0),
        ingredients: recipe.ingredients,
      });
      setLoadedId(recipeId);
    });
    return () => {
      cancelled = true;
    };
  }, [db, recipeId]);

  if (recipeId !== null && (loadedId !== recipeId || draft.id !== recipeId)) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }
  return <RecipeEditor />;
}

function RecipeEditor() {
  const db = useSQLiteContext();
  const router = useRouter();
  const draft = useRecipeDraft();
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);

  const { values, invalid } = parseRecipeFields(draft, draft.ingredients.length);
  const cooked = parseDecimal(draft.cookedWeight);
  const servings = parseDecimal(draft.servings);
  const result = computeRecipe(
    draft.ingredients,
    cooked !== null && cooked > 0 ? cooked : null,
    servings !== null && servings > 0 ? servings : null,
  );
  const bad = (key: 'name' | 'cookedWeight' | 'servings') => showErrors && invalid.has(key);
  const weighedWhole = cooked !== null && cooked > 0;

  const editQuantity = (index: number) => {
    const ing = draft.ingredients[index];
    promptNumber({
      title: ing.name,
      message: `Quantità in ${ing.unit}, da crudo.`,
      defaultValue: numberToInput(ing.quantity),
      min: 0.1,
      max: 20_000,
      onSubmit: (quantity) => recipeDraft.setQuantity(index, quantity),
    });
  };

  /** Grams of the ingredient alone once cooked, e.g. the pasta drained: the best number after the whole pot's. */
  const weighCooked = (index: number) => {
    const ing = draft.ingredients[index];
    const now = result?.ingredients[index];
    promptNumber({
      title: `${ing.name} cotto`,
      message: `Quanto pesa da solo dopo la cottura, ad esempio la pasta scolata. Crudo era ${formatNumber(ing.quantity, 0)} g.`,
      defaultValue: now?.source === 'weighed' ? numberToInput(Math.round(now.cooked), 0) : '',
      min: 1,
      max: 50_000,
      onSubmit: (grams) => recipeDraft.setCooking(index, grams / ing.quantity),
    });
  };

  const pickCooking = async (index: number) => {
    const ing = draft.ingredients[index];
    const chosen = ing.cookFactor ?? null;
    const actions = COOKINGS.map((c) => ({
      label: `${chosen !== null && Math.abs(chosen - c.factor) < 0.001 ? '✓ ' : ''}${capitalize(c.label)}${c.factor === 1 ? '' : ` ×${formatNumber(c.factor, 2)}`}`,
    }));
    const withAuto = chosen !== null;
    const picked = await choose({
      title: `Come cuoce: ${ing.name}`,
      message: 'Quanti grammi diventa ogni grammo crudo. Pasta e riso prendono acqua, carne e pesce la perdono.',
      actions: withAuto ? [...actions, { label: 'Come stimato dall’app' }] : actions,
    });
    if (picked === null) return;
    if (picked === COOKINGS.length) recipeDraft.setCooking(index, null);
    else recipeDraft.setCooking(index, COOKINGS[picked].factor);
  };

  const openIngredient = async (index: number) => {
    const ing = draft.ingredients[index];
    const now = result?.ingredients[index];
    // A pot weighed whole needs nothing about each ingredient's cooking.
    const perIngredient = ing.unit === 'g' && !weighedWhole;
    const picked = await choose({
      title: ing.name,
      message: now && perIngredient ? cookingSentence(ing.quantity, now) : undefined,
      actions: perIngredient
        ? [{ label: 'Cambia quantità' }, { label: 'Come cuoce' }, { label: 'Pesato da cotto…' }, { label: 'Elimina dalla ricetta', destructive: true }]
        : [{ label: 'Cambia quantità' }, { label: 'Elimina dalla ricetta', destructive: true }],
    });
    if (picked === null) return;
    const action = perIngredient ? picked : [0, 3][picked];
    if (action === 0) editQuantity(index);
    else if (action === 1) void pickCooking(index);
    else if (action === 2) weighCooked(index);
    else recipeDraft.removeIngredient(index);
  };

  const save = async () => {
    setShowErrors(true);
    if (!values) return;
    setSaving(true);
    try {
      await saveRecipe(db, { id: draft.id, ...values, ingredients: draft.ingredients });
      haptics.success();
      router.back();
    } catch {
      Alert.alert('Salvataggio non riuscito', 'Riprova tra un momento.');
    } finally {
      setSaving(false);
    }
  };

  const remove = () => {
    const id = draft.id;
    if (id === null) return;
    // As from the list of recipes: back to it, where the recipe is gone with "Annulla".
    router.back();
    deleteWithUndo({ key: `recipe:${id}`, title: 'Ricetta eliminata', run: () => deleteRecipe(db, id) });
  };

  return (
    <ScreenScroll>
      <Stack.Screen options={{ title: draft.id === null ? 'Nuova ricetta' : 'Modifica ricetta' }} />

      <ListGroup>
        <FieldRow
          label="Nome"
          value={draft.name}
          onChangeText={(name) => recipeDraft.set({ name })}
          placeholder="Es. pollo e riso"
          autoCapitalize="sentences"
          invalid={bad('name')}
        />
        <FieldRow
          label="Peso finale cotto"
          value={draft.cookedWeight}
          onChangeText={(cookedWeight) => recipeDraft.set({ cookedWeight })}
          placeholder={result ? `${result.estimated ? '≈ ' : ''}${formatNumber(Math.round(result.weight), 0)}` : '—'}
          suffix="g"
          numeric
          invalid={bad('cookedWeight')}
        />
        <FieldRow
          label="Porzioni"
          value={draft.servings}
          onChangeText={(servingsText) => recipeDraft.set({ servings: servingsText })}
          placeholder="—"
          numeric
          invalid={bad('servings')}
        />
      </ListGroup>
      <SectionFooter>
        {weighedWhole
          ? 'Il peso della pentola dice tutto: la cottura di ogni ingrediente non serve.'
          : result
            ? `${result.estimated ? `Stimato da come cuoce ogni ingrediente, ${formatNumber(Math.round(result.rawWeight), 0)} g da crudo.` : 'Nessun ingrediente cambia peso cuocendo.'} Se pesi tutta la pentola, scrivilo qui: è il numero più preciso.`
            : 'Peso di tutto il piatto cotto. Se non lo sai, si stima da come cuoce ogni ingrediente.'}
      </SectionFooter>

      <SectionTitle>Ingredienti</SectionTitle>
      <ListGroup>
        {draft.ingredients.map((ing, index) => (
          <SwipeToDelete key={ing.uid} onDelete={() => recipeDraft.removeIngredient(index)}>
            <IngredientRow
              name={ing.name}
              quantity={`${formatNumber(ing.quantity, 1)} ${ing.unit}`}
              cooking={ing.unit === 'g' && !weighedWhole ? result?.ingredients[index] : undefined}
              totals={scaleNutrients(ing.per100, ing.quantity)}
              onPress={() => void openIngredient(index)}
              onLongPress={async () => {
                if (await confirmDestructive({ title: ing.name, action: 'Elimina dalla ricetta' })) recipeDraft.removeIngredient(index);
              }}
            />
          </SwipeToDelete>
        ))}
        <ActionRow
          label="Aggiungi ingrediente"
          onPress={() => router.push({ pathname: '/add', params: { mode: 'ingredient' } })}
        />
        <ActionRow
          label="Incolla dal messaggio"
          symbol="sparkles"
          onPress={() => router.push({ pathname: '/add/words', params: { mode: 'ingredient' } })}
        />
      </ListGroup>
      <SectionFooter>
        {draft.ingredients.length > 0
          ? 'Tocca un ingrediente per la quantità e per come cuoce. In arancione quello che l’app ha dedotto dai valori: controlla.'
          : 'Aggiungi gli ingredienti con il loro peso crudo.'}
      </SectionFooter>
      {showErrors && invalid.has('ingredients') ? (
        <AppText variant="subhead" tone="danger" style={styles.error}>
          Aggiungi almeno un ingrediente.
        </AppText>
      ) : null}

      {result ? (
        <>
          <SectionTitle>Valori</SectionTitle>
          <Card style={styles.summary}>
            <SummaryLine label="Tutta la ricetta" detail={`${result.estimated ? '≈ ' : ''}${formatNumber(result.weight, 0)} g`} totals={result.totals} />
            <SummaryLine label="Per 100 g" totals={result.per100} />
            {result.servingSize ? (
              <SummaryLine
                label="Per porzione"
                detail={`${formatNumber(result.servingSize, 0)} g`}
                totals={scaleNutrients(result.per100, result.servingSize)}
              />
            ) : null}
          </Card>
        </>
      ) : null}

      <View style={styles.actions}>
        <Button title="Salva ricetta" onPress={() => void save()} loading={saving} />
        {draft.id !== null ? <Button title="Elimina ricetta" variant="destructive" onPress={remove} /> : null}
      </View>
    </ScreenScroll>
  );
}

function IngredientRow({
  name,
  quantity,
  cooking,
  totals,
  onPress,
  onLongPress,
}: {
  name: string;
  quantity: string;
  /** How it comes out of the pot; none when the whole pot is weighed or it is in ml. */
  cooking?: IngredientCooking;
  totals: Nutrients;
  onPress: () => void;
  onLongPress: () => void;
}) {
  const theme = useTheme();
  const changes = cooking && cooking.factor !== 1;
  const detail = !cooking
    ? quantity
    : changes
      ? `${quantity} crudi → ${cooking.source === 'weighed' ? '' : '≈ '}${formatNumber(Math.round(cooking.cooked), 0)} g ${cooking.source === 'weighed' ? 'pesati' : 'cotti'}`
      : `${quantity} · non cambia cuocendo`;
  const why = cooking && changes && cooking.source !== 'weighed' ? `${cooking.label} ×${formatNumber(cooking.factor, 2)}` : null;
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole="button"
      accessibilityHint="Tocca per quantità e cottura, tieni premuto per eliminarlo"
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.cardPressed }]}>
      <View style={styles.flex}>
        <AppText numberOfLines={1}>{name}</AppText>
        <AppText variant="footnote" tone="textSecondary" numberOfLines={1}>
          {detail}
        </AppText>
        {why ? (
          <AppText variant="footnote" tone={cooking?.source === 'values' ? 'warning' : 'textSecondary'} numberOfLines={1}>
            {cooking?.source === 'values' ? `Sembra un secco che prende acqua ×${formatNumber(cooking.factor, 2)}` : capitalize(why)}
          </AppText>
        ) : null}
      </View>
      <AppText variant="callout" weight="600" numeric>
        {formatKcal(totals.kcal)}
      </AppText>
    </Pressable>
  );
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "500 g crudi diventano ≈ 1.100 g: pasta secca ×2,2." */
function cookingSentence(raw: number, c: IngredientCooking): string {
  const rawText = `${formatNumber(raw, 0)} g crudi`;
  if (c.factor === 1) return `${rawText}: non cambia peso cuocendo.`;
  if (c.source === 'weighed') return `${rawText}, ${formatNumber(Math.round(c.cooked), 0)} g pesati da cotto.`;
  const from = c.source === 'values' ? ' (dedotto dai valori: è un secco come la pasta)' : c.source === 'chosen' ? ' (scelto da te)' : '';
  return `${rawText} diventano ≈ ${formatNumber(Math.round(c.cooked), 0)} g: ${c.label} ×${formatNumber(c.factor, 2)}${from}.`;
}

function SummaryLine({ label, detail, totals }: { label: string; detail?: string; totals: Nutrients }) {
  return (
    <View style={styles.summaryLine}>
      <View style={styles.summaryTop}>
        <AppText weight="600" style={styles.flex}>
          {detail ? `${label} · ${detail}` : label}
        </AppText>
        <AppText weight="600" numeric>
          {`${formatKcal(totals.kcal)} kcal`}
        </AppText>
      </View>
      <MacroInline totals={totals} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  row: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm + 2,
  },
  error: { paddingHorizontal: Spacing.lg, paddingTop: Spacing.sm },
  summary: { gap: Spacing.md },
  summaryLine: { gap: 2 },
  summaryTop: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  actions: { gap: Spacing.sm, paddingTop: Spacing.xl },
});
