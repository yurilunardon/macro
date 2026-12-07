import { describe, expect, it, vi } from 'vitest';

import { PROGRAM_TEMPLATES } from '@/lib/templates';

import { createProgramFromTemplate } from '../programs';
import { programText } from '../program-text';
import { migrateDatabase } from '../schema';
import { createTestDatabase } from './test-database';

vi.mock('expo-sqlite', () => ({ useSQLiteContext: () => null }));
vi.mock('expo-document-picker', () => ({}));
vi.mock('expo-file-system', () => ({ File: class {}, Paths: {} }));
vi.mock('expo-sharing', () => ({}));

describe('a program as text', () => {
  it('lists every day in order with sets, reps, rest and muscles', async () => {
    const db = createTestDatabase();
    await db.execAsync('PRAGMA foreign_keys = ON;');
    await migrateDatabase(db);
    const template = PROGRAM_TEMPLATES.find((t) => t.key === 'shoulders-arms-ppl-ab');
    if (!template) throw new Error('missing template');
    const id = await createProgramFromTemplate(db, template);
    const text = (await programText(db, id)) ?? '';
    expect(text).toContain('Scheda: Spalle braccia e PPL');
    expect(text).toContain('1. Spalle e braccia A');
    expect(text).toContain('8. Legs B');
    expect(text).toContain('- Spinte su panca a 60° con manubri (High incline dumbbell press): 3 × 6–10, recupero 2:30 · Spalle + Petto, Tricipiti · Manubri');
    expect(text).toContain('Plank laterale (Side plank): 2 × 45–60 s');
  });
});
