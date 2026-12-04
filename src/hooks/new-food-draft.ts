import type { FoodFields } from '@/lib/food-validation';

type Draft = {
  fields: FoodFields;
  note: string;
  /** Where the saved food goes back to; without it the new food goes on to its quantity. */
  onSaved?: (id: number) => void;
};

let draft: Draft | null = null;

/**
 * A new food filled in before its form opens — one Gemini found in a meal described — handed to
 * "Nuovo alimento" with `?draft=1`.
 */
export const newFoodDraft = {
  set(next: Draft): void {
    draft = next;
  },
  get(): Draft | null {
    return draft;
  },
  clear(): void {
    draft = null;
  },
};
