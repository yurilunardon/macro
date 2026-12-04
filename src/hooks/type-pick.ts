/**
 * The type picked in the list of types (or just made in Nuovo tipo), handed back to the form of
 * Nuova attività underneath, which is listening while it is open.
 */
let listener: ((typeId: number) => void) | null = null;

export const typePick = {
  listen(fn: (typeId: number) => void): () => void {
    listener = fn;
    return () => {
      if (listener === fn) listener = null;
    };
  },
  /** Whether a form is waiting for a type. */
  waiting(): boolean {
    return listener !== null;
  },
  pick(typeId: number): void {
    listener?.(typeId);
  },
};
