import { File, Paths } from 'expo-file-system';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Platform } from 'react-native';

import { readBackup } from '@/db/backup';
import { seedActivityTypes } from '@/db/calendar';
import { seedExercises } from '@/db/exercises';
import { seedGenericFoods } from '@/db/generic';
import { notifyChange } from '@/db/live';
import { startOver } from '@/db/start-over';

/**
 * Marks that the fresh start of 7 December 2026 has happened on this phone. Outside the database,
 * so a backup restored afterwards is never cleared; a new phone writes it at its first opening.
 */
const MARK = 'start-over-2026-12-07';

/** Clears the tests away once, at the first opening after the update; see db/start-over. */
export async function startOverOnce(db: SQLiteDatabase): Promise<void> {
  if (Platform.OS === 'web') return;
  const mark = new File(Paths.document, MARK);
  if (mark.exists) return;
  // Everything as it was, in a file beside the database, should anything ever be wanted back.
  try {
    const copy = new File(Paths.document, `${MARK}-prima.json`);
    if (!copy.exists) {
      copy.create();
      copy.writeSync(JSON.stringify(await readBackup(db)));
    }
  } catch {
    // Without the copy the fresh start still happens: it was asked for.
  }
  if (await startOver(db)) {
    await seedGenericFoods(db, { force: true });
    await seedExercises(db, { force: true });
    await seedActivityTypes(db);
    notifyChange();
  }
  if (!mark.exists) mark.create();
  mark.writeSync(new Date().toISOString());
}
