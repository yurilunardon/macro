import type { SQLiteDatabase } from 'expo-sqlite';

import type { CoachSupplementDay, DoseBefore, DoseMove } from '@/lib/coach-supplements';
import type { DateKey } from '@/lib/dates';

import { getSetting, setSetting } from './settings';
import { getDoseChanges, setDoseSkipped, setDoseTime } from './supplements';

/** The coach's moves, applied to that day only; what each dose was before is kept for "Annulla". */
export async function applySupplementDay(db: SQLiteDatabase, date: DateKey, moves: readonly DoseMove[]): Promise<void> {
  const changes = await getDoseChanges(db, date, date);
  const before: DoseBefore[] = moves.map((m) => {
    const change = changes.get(`${m.supplementId}:${date}:${m.index}`);
    return { supplementId: m.supplementId, index: m.index, time: change?.time ?? null, skipped: change?.skipped ?? false };
  });
  for (const m of moves) {
    if (m.to === null) await setDoseSkipped(db, m.supplementId, date, m.index, true);
    else {
      await setDoseTime(db, m.supplementId, date, m.index, m.to);
      await setDoseSkipped(db, m.supplementId, date, m.index, false);
    }
  }
  await setSetting(db, 'coachSupplementDay', { date, moves: [...moves], before, at: new Date().toISOString() });
}

/** The last day the coach sorted out, if not undone. */
export async function getSupplementDay(db: SQLiteDatabase): Promise<CoachSupplementDay | null> {
  return getSetting(db, 'coachSupplementDay');
}

/** Puts the doses back as they were before the coach's moves. */
export async function undoSupplementDay(db: SQLiteDatabase): Promise<void> {
  const last = await getSupplementDay(db);
  if (!last) return;
  for (const b of last.before) {
    await setDoseTime(db, b.supplementId, last.date, b.index, b.time);
    await setDoseSkipped(db, b.supplementId, last.date, b.index, b.skipped);
  }
  await setSetting(db, 'coachSupplementDay', null);
}
