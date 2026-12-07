import type { SQLiteDatabase } from 'expo-sqlite';

import { equipmentLabel, isWarmUp, muscleLabel } from '@/lib/exercises';
import { formatDuration } from '@/lib/training';
import { weekdayShort } from '@/lib/calendar';

import { restFor } from './exercises';
import { getDay, getPrograms } from './programs';

/**
 * A program as plain text, to send or paste elsewhere (round 33: to have it looked at): every
 * day in the order they come round, every exercise with sets, reps, rest, muscles and note, and
 * the weekdays of the gym in the plan.
 */
export async function programText(db: SQLiteDatabase, programId: number): Promise<string | null> {
  const program = (await getPrograms(db)).find((p) => p.id === programId);
  if (!program) return null;
  const days = (await Promise.all(program.days.map((d) => getDay(db, d.id)))).filter((d) => d !== null);
  const gym = await db.getAllAsync<{ weekdays: string; time: string | null }>(
    `SELECT p.weekdays, p.time FROM activity_plans p JOIN activity_types t ON t.id = p.type_id
     WHERE t.ref = 'gym' AND (p.end_date IS NULL OR p.end_date >= date('now'))`,
  );
  const weekdays = [...new Set(gym.flatMap((p) => p.weekdays.split(',').filter((d) => d !== '').map(Number)))].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));

  const lines = [`Scheda: ${program.name}`, `${days.length} giorni, a rotazione in questo ordine.`];
  if (weekdays.length > 0) lines.push(`Palestra: ${weekdays.map((d) => weekdayShort(d)).join(', ')} (${weekdays.length} volte a settimana).`);
  for (const [i, day] of days.entries()) {
    lines.push('', `${i + 1}. ${day.name}`);
    for (const p of day.exercises) {
      if (isWarmUp(p.exercise)) {
        lines.push('- Riscaldamento');
        continue;
      }
      const e = p.exercise;
      const name = e.nameEn && e.nameEn !== e.name ? `${e.name} (${e.nameEn})` : e.name;
      const reps = e.kind === 'time' ? `${p.repMin}–${p.repMax} s` : `${p.repMin}–${p.repMax}`;
      const muscles = `${muscleLabel(e.muscle)}${e.secondary.length ? ` + ${e.secondary.map(muscleLabel).join(', ')}` : ''}`;
      lines.push(`- ${name}: ${p.sets} × ${reps}, recupero ${formatDuration(p.restSeconds ?? restFor(e))} · ${muscles} · ${equipmentLabel(e.equipment)}`);
      const note = [p.note, e.note].filter(Boolean).join(' / ');
      if (note) lines.push(`  nota: ${note}`);
    }
  }
  return lines.join('\n');
}
