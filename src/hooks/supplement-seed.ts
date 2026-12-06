import type { Supplement } from '@/lib/supplements';

/**
 * A supplement a screen already has in hand, given to its sheet as it opens: the sheet starts
 * filled in, instead of a spinner for the moment it takes to read it (round 30).
 */
const seeds = new Map<number, Supplement>();

export const supplementSeed = {
  set(supplement: Supplement): void {
    seeds.clear();
    seeds.set(supplement.id, supplement);
  },
  get: (id: number): Supplement | undefined => seeds.get(id),
};
