import { Directory, File, Paths } from 'expo-file-system';
import type { SQLiteDatabase } from 'expo-sqlite';

import { saveHealthSamples } from '@/db/health';
import { HEALTH_KINDS, isHealthKind, parseHealthSamples, samplesFromLists, splitByKind } from '@/lib/health';

/**
 * What Shortcuts left for the app (plugins/health-intents/FuelHealthIntents.swift writes one file
 * per call in Documents/health-inbox), read into the database and then deleted. A file that cannot
 * be read is deleted too: it would fail the same way every time.
 */
export async function importHealthInbox(db: SQLiteDatabase): Promise<{ files: number; added: number }> {
  let folder: Directory;
  try {
    folder = new Directory(Paths.document, 'health-inbox');
    if (!folder.exists) return { files: 0, added: 0 };
  } catch {
    return { files: 0, added: 0 };
  }
  let files = 0;
  let added = 0;
  const entries = folder.list().filter((e): e is File => e instanceof File && e.name.endsWith('.json'));
  // Oldest first: the names start with the time they were written.
  entries.sort((x, y) => x.name.localeCompare(y.name));
  for (const file of entries) {
    try {
      const payload = JSON.parse(file.textSync()) as { kind?: unknown; samples?: unknown; starts?: unknown; ends?: unknown; values?: unknown };
      if (isHealthKind(payload.kind) && Array.isArray(payload.starts)) {
        const samples = samplesFromLists(payload.starts, payload.ends, payload.values, HEALTH_KINDS[payload.kind].whole ?? false);
        added += await saveHealthSamples(db, payload.kind, samples);
      } else if (isHealthKind(payload.kind) && typeof payload.samples === 'string') {
        for (const [kind, text] of splitByKind(payload.samples, payload.kind)) {
          const { samples } = parseHealthSamples(text, HEALTH_KINDS[kind].whole ?? false);
          added += await saveHealthSamples(db, kind, samples);
        }
      }
      files += 1;
    } catch {
      // Unreadable: dropped below.
    }
    try {
      file.delete();
    } catch {
      // Left for next time.
    }
  }
  return { files, added };
}
