import { formatNumber, parseDecimal } from './format';
import { scaleNutrients, sumNutrients, type Nutrients, type Unit } from './nutrition';
import { normalizeSearch } from './search';

/** An ingredient keeps a copy of the food's values, so later edits to the food do not change the recipe. */
export type RecipeIngredient = {
  foodId: number | null;
  name: string;
  brand: string | null;
  unit: Unit;
  quantity: number;
  per100: Nutrients;
  /**
   * Cooked grams for each raw gram, chosen by hand or weighed; null (or missing) leaves it to
   * `cookingOf`.
   */
  cookFactor?: number | null;
};

export type RecipeComputation = {
  totals: Nutrients;
  /** Sum of the ingredient quantities (ml counted as g). */
  rawWeight: number;
  /** Cooked weight if given, otherwise the weight the cooking gives. */
  weight: number;
  /** The weight comes from the cooking, not from a scale. */
  estimated: boolean;
  /** What the cooking changes, for the estimate: "pasta ×2,2". */
  cooking: string[];
  /** Each ingredient as it comes out of the pot, in order. */
  ingredients: IngredientCooking[];
  per100: Nutrients;
  servingSize: number | null;
};

/** What happens to a food in the pot: how much it weighs cooked for each gram raw. */
export type Cooking = { label: string; factor: number };

/**
 * Where an ingredient's cooking comes from: its name, its values (a dry starch with no name the
 * app knows, e.g. "Bigoli" from a barcode), chosen by hand, or weighed after cooking.
 */
export type CookingSource = 'name' | 'values' | 'chosen' | 'weighed' | 'none';

export type IngredientCooking = { factor: number; label: string; source: CookingSource; cooked: number };

/** The choices for an ingredient, in the order they are offered. */
export const COOKINGS: readonly Cooking[] = [
  { label: 'pasta secca', factor: 2.2 },
  { label: 'pasta fresca', factor: 1.6 },
  { label: 'riso', factor: 2.6 },
  { label: 'cereali', factor: 2.5 },
  { label: 'legumi secchi', factor: 2.4 },
  { label: 'carne', factor: 0.75 },
  { label: 'pesce', factor: 0.8 },
  { label: 'verdure in padella', factor: 0.8 },
  { label: 'non cambia', factor: 1 },
];

const COOKED = /\b(cott|lessat|bollit|arrost|grigliat|alla griglia|al forno|al vapore|fritt|in scatola|sgocciolat|precott|tegamino|strapazzat|sodo|surgelat)/;
const NOT_COOKED_IN_WATER = /\b(gallett|soffiat|bevanda|latte|cracker|biscott|fiocchi|sfoglia|frolla|brise|pizza|pane|pangrattato|caffe|crema|gelato|budino|torta)/;
const FISH = /\b(salmone|merluzz|nasello|branzino|orata|sogliola|platessa|trota|spada|sgombr|alici|acciugh|gamber|calamar|totan|polpo|seppi|tonno fresco|cozze|vongole|pesce|filetto di (merluzzo|platessa|salmone))/;
const PRESERVED = /\b(sottolio|sott olio|scatol|affumicat|al naturale|salamoia|prosciutto|bresaola|salame|mortadella|wurstel|speck|coppa|pancetta|guanciale|lardo)/;
const MEAT = /\b(pollo|tacchino|manzo|vitell|maiale|agnello|coniglio|macinat|salsicc|bistecc|filetto|lonza|fesa|sovracosc|cosc|petto|hamburger|spezzatino|arista|braciol|polpett|carne)/;
const PASTA = /\b(pasta|spaghett|penne|fusilli|rigatoni|maccheroni|tagliatelle|fettuccine|linguine|farfalle|tortiglioni|paccheri|orecchiette|bucatini|mezze maniche|ditalini|tagliolini|pappardelle|vermicelli|trofie|sedanini|conchiglie|caserecce|casarecce|gramigna|stelline|noodles|bigoli|bigol|pici|strozzapreti|gnocchetti|tonnarelli|spaghettoni|maltagliati|garganelli|mafald|lumache|lumaconi|ziti|calamarata|candele|chitarra|cavatelli|fregola|risoni|pastina|anellini|anelletti|gemelli|radiatori|reginette|tubetti|capellini|fidelini|vermicelloni|busiate|corallini|quadrucci|mezzi|lasagnette|sagne|scialatielli|pizzoccheri|udon|soba|ramen|tagliatelline|ditali|elicoidali|lumachine|nidi|matassine)/;
/** Dry foods that are not boiled in water, though their values look like pasta's. */
const NOT_BOILED = /\b(farin|semola rimacinat|fecola|amido|maizena|zucchero|cacao|lievito|cereali|muesli|granola|corn ?flakes|grissin|fette biscottate|taralli|wafer|merend|snack|barrett|cornflakes|pan di spagna|savoiard|panatura|crusca|polver|proteine|whey|cioccolat)/;
const DRY_LEGUMES = /\b(ceci|fagiol|lenticch|fave|piselli|soia|cicerch|lupini|azuki).*\bsecc|\bsecc.*\b(ceci|fagiol|lenticch|fave|piselli|soia|cicerch)/;

/**
 * How cooking changes an ingredient's weight, from its name: dry pasta, rice, grains and dry
 * legumes take water, raw meat and fish lose it. Foods already cooked, and the rest, stay as they are.
 */
export function cookingOf(name: string, unit: Unit = 'g'): Cooking | null {
  if (unit !== 'g') return null;
  const n = normalizeSearch(name);
  if (COOKED.test(n)) return null;
  if (/\bpolenta\b/.test(n)) return { label: 'polenta', factor: 4 };
  if (/\blasagn/.test(n)) return { label: 'lasagne', factor: 2 };
  if (NOT_COOKED_IN_WATER.test(n)) return null;
  if (PASTA.test(n)) return /\bfresc/.test(n) ? { label: 'pasta fresca', factor: 1.6 } : { label: 'pasta secca', factor: 2.2 };
  if (/\b(gnocchi|tortellini|ravioli|cappelletti|agnolotti)\b/.test(n)) return { label: 'pasta fresca', factor: 1.6 };
  if (/\briso\b/.test(n)) return { label: 'riso', factor: 2.6 };
  if (/\b(couscous|cous cous)\b/.test(n)) return { label: 'couscous', factor: 2.4 };
  if (/\bquinoa\b/.test(n)) return { label: 'quinoa', factor: 2.7 };
  if (/\b(farro|orzo|bulgur|grano saraceno|miglio|amaranto)\b/.test(n)) return { label: 'cereali', factor: 2.5 };
  if (DRY_LEGUMES.test(n)) return { label: 'legumi secchi', factor: 2.4 };
  if (PRESERVED.test(n)) return null;
  if (FISH.test(n)) return { label: 'pesce', factor: 0.8 };
  if (MEAT.test(n)) return { label: 'carne', factor: 0.75 };
  return null;
}

/**
 * A dry starch the name says nothing about: about 330–400 kcal, mostly carbohydrates, little fat
 * and sugar, as dry pasta, rice and grains are. In a pot it is boiled and takes water.
 */
export function looksDryStarch(name: string, per100: Nutrients): boolean {
  const n = normalizeSearch(name);
  if (COOKED.test(n) || NOT_COOKED_IN_WATER.test(n) || NOT_BOILED.test(n)) return false;
  return (
    per100.kcal >= 320 &&
    per100.kcal <= 400 &&
    per100.carbs >= 60 &&
    per100.fat <= 6 &&
    per100.protein <= 16 &&
    (per100.sugars === null || per100.sugars <= 8)
  );
}

/** The label of a factor chosen by hand: the choice it matches, or the bare factor. */
function chosenLabel(factor: number, auto: Cooking | null): string {
  if (auto && Math.abs(auto.factor - factor) < 0.001) return auto.label;
  return COOKINGS.find((c) => Math.abs(c.factor - factor) < 0.001)?.label ?? `×${formatNumber(factor, 2)}`;
}

/** How an ingredient comes out of the pot, and why. */
export function ingredientCooking(i: Computable): IngredientCooking {
  const unit = i.unit ?? 'g';
  const byName = i.name ? cookingOf(i.name, unit) : null;
  const set = i.cookFactor ?? null;
  if (set !== null && set > 0) {
    const preset = COOKINGS.some((c) => Math.abs(c.factor - set) < 0.001);
    return { factor: set, label: chosenLabel(set, byName), source: preset ? 'chosen' : 'weighed', cooked: i.quantity * set };
  }
  if (byName) return { factor: byName.factor, label: byName.label, source: 'name', cooked: i.quantity * byName.factor };
  if (unit === 'g' && i.name && looksDryStarch(i.name, i.per100)) {
    return { factor: 2.2, label: 'secco, prende acqua', source: 'values', cooked: i.quantity * 2.2 };
  }
  return { factor: 1, label: 'non cambia', source: 'none', cooked: i.quantity };
}

type Computable = Pick<RecipeIngredient, 'quantity' | 'per100'> & { name?: string; unit?: Unit; cookFactor?: number | null };

/**
 * Values of the finished dish per 100 g. Cooking changes the weight (pasta absorbs water,
 * meat loses it): the cooked weight, when known, gives the best numbers; otherwise it is
 * estimated from what cooking does to each ingredient.
 */
export function computeRecipe(
  ingredients: readonly Computable[],
  cookedWeight: number | null,
  servings: number | null,
): RecipeComputation | null {
  if (ingredients.length === 0) return null;
  const totals = sumNutrients(ingredients.map((i) => scaleNutrients(i.per100, i.quantity)));
  const rawWeight = ingredients.reduce((sum, i) => sum + i.quantity, 0);
  const cooking = new Map<string, number>();
  const each = ingredients.map(ingredientCooking);
  let cookedEstimate = 0;
  for (const c of each) {
    if (c.factor !== 1) cooking.set(c.label, c.factor);
    cookedEstimate += c.cooked;
  }
  const weighed = cookedWeight !== null && cookedWeight > 0;
  const weight = weighed ? cookedWeight : cookedEstimate;
  if (weight <= 0) return null;
  return {
    totals,
    rawWeight,
    weight,
    estimated: !weighed && cooking.size > 0,
    cooking: [...cooking].map(([label, factor]) => (label.startsWith('×') ? label : `${label} ×${formatNumber(factor, 2)}`)),
    ingredients: each,
    per100: scaleNutrients(totals, 10_000 / weight),
    servingSize: servings && servings > 0 ? weight / servings : null,
  };
}

export type RecipeFields = { name: string; cookedWeight: string; servings: string };

/** Validates the recipe form; empty cooked weight and servings are allowed. */
export function parseRecipeFields(f: RecipeFields, ingredientCount: number) {
  const invalid = new Set<keyof RecipeFields | 'ingredients'>();
  const name = f.name.trim();
  if (name === '') invalid.add('name');
  if (ingredientCount === 0) invalid.add('ingredients');

  const optional = (text: string, max: number) => {
    if (text.trim() === '') return null;
    const value = parseDecimal(text);
    return value !== null && value > 0 && value <= max ? value : undefined;
  };
  const cookedWeight = optional(f.cookedWeight, 50_000);
  if (cookedWeight === undefined) invalid.add('cookedWeight');
  const servings = optional(f.servings, 100);
  if (servings === undefined) invalid.add('servings');

  return {
    invalid,
    values:
      invalid.size === 0
        ? { name, cookedWeight: cookedWeight ?? null, servings: servings ?? null }
        : null,
  };
}
