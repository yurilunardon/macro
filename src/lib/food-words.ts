/**
 * Food written in words — the ingredients of a recipe sent in a message, or a meal described —
 * read by the coach into foods of the app with their amounts. The model only picks foods and
 * guesses amounts; the values come from the app's foods, except for those it does not have.
 */
import type { FoodFields } from './food-validation';
import { numberToInput } from './format';
import type { Nutrients, Unit } from './nutrition';
import { normalizeSearch } from './search';

/** What the text is: a dish cooked from raw ingredients, or a meal already eaten. */
export type WordsKind = 'recipe' | 'meal';

/** The brand given to the foods the coach had to make up, so they are told apart. */
export const COACH_BRAND = 'Stima del coach';

export type CatalogFood = { id: number; name: string; brand: string | null; unit: Unit };

export type WordsFood =
  | { kind: 'known'; id: number }
  | { kind: 'new'; name: string; brand: string | null; unit: Unit; per100: Nutrients };

export type WordsItem = {
  food: WordsFood;
  name: string;
  unit: Unit;
  amount: number;
  /** The amount was not written: the model guessed it. */
  guessed: boolean;
  /** How it was guessed: "una bottiglia". */
  why: string | null;
  /** It may not have been there, e.g. sugar in a coffee: left unticked. */
  optional: boolean;
};

export type WordsResult = { title: string; items: WordsItem[] };

export const WORDS_SCHEMA = {
  type: 'OBJECT',
  properties: {
    title: { type: 'STRING' },
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          foodId: { type: 'INTEGER', nullable: true },
          name: { type: 'STRING' },
          unit: { type: 'STRING', enum: ['g', 'ml'] },
          amount: { type: 'NUMBER' },
          guessed: { type: 'BOOLEAN' },
          why: { type: 'STRING' },
          optional: { type: 'BOOLEAN' },
          kcal: { type: 'NUMBER' },
          protein: { type: 'NUMBER' },
          carbs: { type: 'NUMBER' },
          fat: { type: 'NUMBER' },
          // Only for a food not in the catalogue: what its label would say besides the four.
          brand: { type: 'STRING' },
          sugars: { type: 'NUMBER' },
          satFat: { type: 'NUMBER' },
          fiber: { type: 'NUMBER' },
          salt: { type: 'NUMBER' },
        },
        // The values always: a food given an id that is not in the catalogue still has them.
        required: ['name', 'unit', 'amount', 'guessed', 'kcal', 'protein', 'carbs', 'fat'],
      },
    },
  },
  required: ['title', 'items'],
} as const;

/** The foods the model chooses from, one per line: "12|Pasta di semola, cruda|g". */
/** Words that say nothing about which food: articles, amounts, "ho mangiato". */
const NOT_FOODS = new Set(
  'del della dello dei delle degli con una uno per sul sulla nel nella alla allo agli alle dal dalla circa poi mezzo mezza piatto porzione porzioni cucchiaio cucchiai cucchiaino pezzo pezzi fetta fette grammi gr ml litro bicchiere tazza ho mangiato bevuto preso anche piu poco tanto tipo fatto fatta confezione confezionato confezionata confezionati confezionate'.split(' '),
);

/**
 * The beginnings of the words of a meal described, to find the basic foods it may mean: a few
 * letters short of the end, so plurals and endings still match ("lasagne" finds "lasagna").
 */
export function catalogStems(text: string): string[] {
  const stems = new Set<string>();
  for (const word of normalizeSearch(text).split(' ')) {
    if (word.length < 3 || /\d/.test(word) || NOT_FOODS.has(word)) continue;
    stems.add(word.length >= 6 ? word.slice(0, -2) : word.length >= 4 ? word.slice(0, -1) : word);
  }
  return [...stems].slice(0, 12);
}

export function catalogText(foods: readonly CatalogFood[]): string {
  return foods.map((f) => `${f.id}|${f.brand ? `${f.name} (${f.brand})` : f.name}|${f.unit}`).join('\n');
}

export function wordsSystem(catalog: readonly CatalogFood[]): string {
  return [
    'Sei dentro un’app italiana per contare calorie. Ti arriva un testo scritto da una persona: gli ingredienti di una ricetta oppure un pasto già mangiato. Trasformalo in alimenti con le quantità. Rispondi solo in JSON.',
    '',
    'Regole:',
    '- Per ogni alimento scegli dal CATALOGO l’id di quello più adatto (foodId). Per una RICETTA scegli la versione cruda o secca, come si pesa prima di cucinare; per un PASTO la versione già pronta o cotta.',
    '- Se nel catalogo non c’è niente di adatto, foodId null: dai name (nome breve e generico, in italiano), unit, e i valori medi per 100 g o 100 ml in kcal, protein, carbs, fat, e se li sai sugars, satFat, fiber, salt.',
    '- name: il nome dell’alimento scelto. unit: quella del catalogo. amount: la quantità in quell’unità.',
    '- Se la quantità è scritta in grammi o ml usala, guessed false. Se è a parole («una bottiglia», «2 mozzarelle», «un filo d’olio», «q.b.») o manca, stimala con le porzioni tipiche italiane: guessed true e in why come l’hai stimata, al massimo cinque parole («una bottiglia», «2 da 125 g», «non detto»).',
    '- Un numero senza unità vicino a un ingrediente sono grammi («300 di macinato» = 300 g).',
    '- Sale, pepe, spezie, erbe e acqua di cottura non metterli.',
    '- Un prodotto confezionato di una marca («lasagne Giovanni Rana», «yogurt greco Fage», «Pan di Stelle») tienilo intero, mai scomposto: se nel catalogo non c’è quel prodotto, foodId null, name senza la marca («Lasagne alla bolognese»), brand la marca («Giovanni Rana»), i valori per 100 g della sua etichetta come li conosci (anche sugars, satFat, fiber, salt), amount la confezione intera se si capisce che l’ha mangiata tutta, altrimenti una porzione.',
    '- In un PASTO, scomponi i piatti nei loro ingredienti principali solo se nel catalogo non c’è il piatto intero; dai le porzioni di un piatto normale. optional true per quello che potrebbe non esserci (lo zucchero nel caffè). In una RICETTA optional è sempre false.',
    '- title: il nome breve del piatto o del pasto, con la maiuscola («Pasta al forno», «Colazione al bar»).',
    '',
    'CATALOGO (id|nome|unità):',
    catalogText(catalog),
  ].join('\n');
}

export function wordsQuestion(kind: WordsKind, text: string): string {
  return kind === 'recipe' ? `RICETTA:\n${text.trim()}` : `PASTO GIÀ MANGIATO:\n${text.trim()}`;
}

/** A number, also written as text ("180", "12,5"). */
const num = (v: unknown): number | null => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v.trim().replace(',', '.')) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
};

/** The JSON of an answer, also when it comes between ``` fences or with words around it. */
export function answerJson(text: string): unknown {
  const attempts = [text, text.replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '')];
  const from = text.indexOf('{');
  const to = text.lastIndexOf('}');
  if (from >= 0 && to > from) attempts.push(text.slice(from, to + 1));
  for (const attempt of attempts) {
    try {
      return JSON.parse(attempt);
    } catch {
      // The next way.
    }
  }
  return undefined;
}

/** Why an answer gave no foods, for the Gemini log. */
export function whyNoFoods(json: string): string {
  const data = answerJson(json) as { items?: unknown } | undefined;
  if (data === undefined) return 'risposta non in JSON';
  if (!data || typeof data !== 'object' || !Array.isArray(data.items)) return 'risposta senza «items»';
  if (data.items.length === 0) return 'nessun alimento nella risposta';
  return `${data.items.length} alimenti scartati (id sconosciuti, valori o quantità impossibili)`;
}

function per100Of(raw: Record<string, unknown>): Nutrients | null {
  const kcal = num(raw.kcal);
  const protein = num(raw.protein);
  const carbs = num(raw.carbs);
  const fat = num(raw.fat);
  if (kcal === null || protein === null || carbs === null || fat === null) return null;
  if (kcal < 0 || kcal > 900 || [protein, carbs, fat].some((v) => v < 0 || v > 100) || protein + carbs + fat > 105) return null;
  // The label's other values, when given and possible: a part never more than its whole.
  const part = (v: unknown, whole: number) => {
    const n = num(v);
    return n !== null && n >= 0 && n <= whole ? n : null;
  };
  return { kcal, protein, carbs, fat, sugars: part(raw.sugars, carbs), satFat: part(raw.satFat, fat), fiber: part(raw.fiber, 100), salt: part(raw.salt, 100) };
}

/** The model's answer, kept only where it makes sense: foods that exist, amounts and values that can be. */
export function parseWords(json: string, catalog: ReadonlyMap<number, CatalogFood>, kind: WordsKind): WordsResult | null {
  const data = answerJson(json);
  if (!data || typeof data !== 'object') return null;
  const d = data as { title?: unknown; items?: unknown };
  if (!Array.isArray(d.items)) return null;
  const items: WordsItem[] = [];
  for (const entry of d.items.slice(0, 30)) {
    if (!entry || typeof entry !== 'object') continue;
    const raw = entry as Record<string, unknown>;
    const amount = num(raw.amount);
    if (amount === null || amount <= 0 || amount > 5000) continue;
    const id = num(raw.foodId);
    const known = id !== null ? catalog.get(id) : undefined;
    const why = typeof raw.why === 'string' && raw.why.trim() ? raw.why.trim().slice(0, 60) : null;
    const base = { amount: Math.round(amount), guessed: raw.guessed === true, why, optional: kind === 'meal' && raw.optional === true };
    if (known) {
      items.push({ ...base, food: { kind: 'known', id: known.id }, name: known.name, unit: known.unit });
      continue;
    }
    const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 80) : '';
    const per100 = per100Of(raw);
    if (!name || !per100) continue;
    const unit: Unit = raw.unit === 'ml' ? 'ml' : 'g';
    const brand = typeof raw.brand === 'string' && raw.brand.trim() ? raw.brand.trim().slice(0, 60) : null;
    items.push({ ...base, food: { kind: 'new', name, brand, unit, per100 }, name, unit });
  }
  if (items.length === 0) return null;
  const title = typeof d.title === 'string' && d.title.trim() ? d.title.trim().slice(0, 60) : kind === 'recipe' ? 'Ricetta' : 'Pasto';
  return { title, items };
}

/**
 * A food Gemini made up, as the form of a new food filled in: checked by the user before it is
 * saved. A whole pack eaten becomes its serving, so the quantity is one tap.
 */
export function fieldsFromWords(item: WordsItem): FoodFields | null {
  if (item.food.kind !== 'new') return null;
  const { name, brand, unit, per100 } = item.food;
  const pack = item.why !== null && /confezion/i.test(item.why);
  const value = (v: number | null, decimals = 1) => (v === null ? '' : numberToInput(v, decimals));
  return {
    name,
    brand: brand ?? '',
    barcode: '',
    unit,
    servingSize: pack ? numberToInput(item.amount) : '',
    servingLabel: pack ? 'confezione' : '',
    kcal: numberToInput(per100.kcal, 0),
    protein: value(per100.protein),
    carbs: value(per100.carbs),
    sugars: value(per100.sugars),
    fat: value(per100.fat),
    satFat: value(per100.satFat),
    fiber: value(per100.fiber),
    salt: value(per100.salt, 2),
  };
}

/** Text that reads as more than one food: worth the coach rather than the search. */
export function looksLikeSeveral(text: string): boolean {
  const t = text.trim().toLowerCase();
  return /,|\+|\be\b|\bed\b|\bcon\b|\n/.test(t) || t.split(/\s+/).length >= 4;
}
