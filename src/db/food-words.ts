import type { SQLiteDatabase } from 'expo-sqlite';

import { COACH_BRAND, catalogStems, type CatalogFood, type WordsItem } from '@/lib/food-words';
import type { Food } from '@/lib/nutrition';

import { getFood, insertFood } from './foods';

/**
 * The foods the coach chooses from: the user's own and recipes, favourites and the ones logged
 * lately, and of the basic ones only those whose name shares a word with the text. All the basic
 * ones made the question several times longer, and the wait with it.
 */
export async function getWordsCatalog(db: SQLiteDatabase, text: string): Promise<CatalogFood[]> {
  const own = await db.getAllAsync<CatalogFood>(
    `SELECT id, name, brand, unit FROM foods
     WHERE source IN ('custom', 'recipe') OR favorite = 1
       OR id IN (SELECT food_id FROM entries WHERE food_id IS NOT NULL GROUP BY food_id ORDER BY MAX(created_at) DESC LIMIT 80)
     ORDER BY id DESC
     LIMIT 250`,
  );
  const stems = catalogStems(text);
  const basic =
    stems.length === 0
      ? []
      : await db.getAllAsync<CatalogFood>(
          `SELECT id, name, brand, unit FROM foods
           WHERE source = 'generic' AND (${stems.map(() => 'search_text LIKE ?').join(' OR ')})
           ORDER BY id
           LIMIT 200`,
          ...stems.map((stem) => `%${stem}%`),
        );
  const seen = new Set(own.map((f) => f.id));
  return [...own, ...basic.filter((f) => !seen.has(f.id))];
}

/** The food of each item; those the coach made up become the user's own, found again next time. */
export async function resolveWords(db: SQLiteDatabase, items: readonly WordsItem[]): Promise<{ food: Food; amount: number }[]> {
  const out: { food: Food; amount: number }[] = [];
  for (const item of items) {
    let food: Food | null = null;
    if (item.food.kind === 'known') {
      food = await getFood(db, item.food.id);
    } else {
      const same = await db.getFirstAsync<{ id: number }>(
        `SELECT id FROM foods WHERE source = 'custom' AND brand = ? AND name = ? COLLATE NOCASE`,
        item.food.brand ?? COACH_BRAND,
        item.food.name,
      );
      const id =
        same?.id ??
        (await insertFood(db, {
          barcode: null,
          name: item.food.name,
          brand: item.food.brand ?? COACH_BRAND,
          unit: item.food.unit,
          per100: item.food.per100,
          servingSize: null,
          servingLabel: null,
          imageUrl: null,
          source: 'custom',
        }));
      food = await getFood(db, id);
    }
    if (food) out.push({ food, amount: item.amount });
  }
  return out;
}
