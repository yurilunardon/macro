import type { SQLiteDatabase } from 'expo-sqlite';

import { todayKey, type DateKey } from '@/lib/dates';
import { loadIncrement, type Muscle } from '@/lib/exercises';
import { loadPoints, loadSummary, type LoadSummary } from '@/lib/loads';
import {
  bestOneRepMax,
  dayIcon,
  isSetType,
  isWorkSet,
  suggestNext,
  tonnage,
  type DayIcon,
  type LoggedSet,
  type SetType,
  type Suggestion,
  setTimeTotals,
  type SetTimeTotals,
} from '@/lib/training';
import { isWarmUp } from '@/lib/exercises';

import { exerciseFromRow, type Exercise, type ExerciseRow } from './exercises';
import { notifyChange } from './live';
import { moveRow, setOrder } from './ordering';
import { DEFAULT_PLAN, getDay } from './programs';

export type WorkoutSet = LoggedSet & {
  id: number;
  /** Suggested load and reps, shown greyed in the empty fields. */
  targetWeight: number | null;
  targetReps: number | null;
  /** When it was ticked. */
  doneAt: string | null;
  /** About when it started: when the rest before it ended. Unknown for the first set, or if ticked before that. */
  startedAt: string | null;
};

export type WorkoutExercise = {
  id: number;
  exercise: Exercise;
  repMin: number | null;
  repMax: number | null;
  restSeconds: number | null;
  note: string | null;
  sets: WorkoutSet[];
  /** The sets of the last session with this exercise, for the "Precedente" column. */
  previous: LoggedSet[];
  suggestion: Suggestion;
};

export type Workout = {
  id: number;
  dayId: number | null;
  name: string;
  date: DateKey;
  startedAt: string;
  endedAt: string | null;
  notes: string | null;
  exercises: WorkoutExercise[];
  /** The symbol of its program day (or guessed from its name), for its colour. */
  icon?: DayIcon;
};

type SetRow = {
  id: number;
  workout_exercise_id: number;
  type: string;
  weight: number | null;
  reps: number | null;
  seconds: number | null;
  rir: number | null;
  target_weight: number | null;
  target_reps: number | null;
  done: number;
  done_at: string | null;
  started_at: string | null;
};

function setFromRow(row: SetRow): WorkoutSet {
  return {
    id: row.id,
    type: isSetType(row.type) ? row.type : 'normal',
    weight: row.weight,
    reps: row.reps,
    seconds: row.seconds,
    rir: row.rir,
    done: row.done === 1,
    targetWeight: row.target_weight,
    targetReps: row.target_reps,
    doneAt: row.done_at,
    startedAt: row.started_at,
  };
}

const EXERCISE_COLUMNS =
  'e.id, e.ref, e.name, e.name_en, e.muscle, e.secondary, e.equipment, e.kind, e.track_rir, e.rest_seconds, e.note';

/** The sets of the last finished workout with this exercise, started before `before`. */
export async function getLastSets(db: SQLiteDatabase, exerciseId: number, before: string): Promise<LoggedSet[]> {
  const last = await db.getFirstAsync<{ id: number }>(
    `SELECT we.id FROM workout_exercises we JOIN workouts w ON w.id = we.workout_id
     WHERE we.exercise_id = ? AND w.ended_at IS NOT NULL AND w.started_at < ?
     ORDER BY w.started_at DESC, we.position LIMIT 1`,
    exerciseId,
    before,
  );
  if (!last) return [];
  const rows = await db.getAllAsync<SetRow>(
    'SELECT * FROM workout_sets WHERE workout_exercise_id = ? ORDER BY position, id',
    last.id,
  );
  return rows.map(setFromRow);
}

function suggestionFor(exercise: Exercise, plan: { sets: number; repMin: number; repMax: number }, previous: LoggedSet[]) {
  return suggestNext(plan, previous, loadIncrement(exercise.equipment), exercise.kind);
}

function targetsOf(suggestion: Suggestion): { weight: number | null; reps: number | null } {
  if (suggestion.kind === 'increase' || suggestion.kind === 'repeat') return { weight: suggestion.weight, reps: suggestion.reps };
  if (suggestion.kind === 'hold') return { weight: null, reps: null };
  return { weight: null, reps: null };
}

async function insertSets(
  db: SQLiteDatabase,
  workoutExerciseId: number,
  count: number,
  target: { weight: number | null; reps: number | null },
  from = 0,
  type: SetType = 'normal',
): Promise<void> {
  for (let i = 0; i < count; i++) {
    await db.runAsync(
      `INSERT INTO workout_sets (workout_exercise_id, position, type, target_weight, target_reps)
       VALUES (?, ?, ?, ?, ?)`,
      workoutExerciseId,
      from + i,
      type,
      target.weight,
      target.reps,
    );
  }
}

/** The workout in progress, if any: there is only ever one. */
export async function getActiveWorkout(
  db: SQLiteDatabase,
): Promise<{ id: number; name: string; icon: DayIcon; startedAt: string; dayId: number | null } | null> {
  const row = await db.getFirstAsync<{ id: number; name: string; icon: string | null; started_at: string; day_id: number | null }>(
    `SELECT w.id, w.name, d.icon, w.started_at, d.id AS day_id FROM workouts w LEFT JOIN program_days d ON d.id = w.day_id
     WHERE w.ended_at IS NULL ORDER BY w.started_at DESC LIMIT 1`,
  );
  return row ? { id: row.id, name: row.name, icon: dayIcon(row.name, row.icon), startedAt: row.started_at, dayId: row.day_id } : null;
}

/**
 * Starts a workout from a day of a program (its exercises and sets, with the suggested loads)
 * or an empty one. If one is already running, that one is returned instead.
 */
export async function startWorkout(
  db: SQLiteDatabase,
  { dayId = null, name = null, now = new Date(), quiet = false }: { dayId?: number | null; name?: string | null; now?: Date; quiet?: boolean } = {},
): Promise<number> {
  const active = await getActiveWorkout(db);
  if (active) return active.id;
  const day = dayId !== null ? await getDay(db, dayId) : null;
  const startedAt = now.toISOString();
  const planned = day?.exercises ?? [];
  const previous = await Promise.all(planned.map((p) => getLastSets(db, p.exercise.id, startedAt)));
  let workoutId = 0;
  // All in one write: row by row, each reached the disk on its own and it took a good part of a second.
  await db.withExclusiveTransactionAsync(async (tx) => {
    const workout = await tx.runAsync(
      'INSERT INTO workouts (day_id, name, date, started_at) VALUES (?, ?, ?, ?)',
      day?.id ?? null,
      day?.name ?? name ?? 'Allenamento libero',
      todayKey(now),
      startedAt,
    );
    workoutId = workout.lastInsertRowId;
    for (const [position, p] of planned.entries()) {
      const warmUp = isWarmUp(p.exercise);
      const inserted = await tx.runAsync(
        `INSERT INTO workout_exercises (workout_id, exercise_id, position, rep_min, rep_max, rest_seconds, note)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        workoutId,
        p.exercise.id,
        position,
        warmUp ? null : p.repMin,
        warmUp ? null : p.repMax,
        p.restSeconds,
        p.note,
      );
      if (warmUp) await insertSets(tx, inserted.lastInsertRowId, 1, { weight: null, reps: null }, 0, 'warmup');
      else await insertSets(tx, inserted.lastInsertRowId, p.sets, targetsOf(suggestionFor(p.exercise, p, previous[position])));
    }
  });
  if (!quiet) notifyChange('training', 'settings');
  return workoutId;
}

export async function getWorkout(db: SQLiteDatabase, id: number): Promise<Workout | null> {
  const row = await db.getFirstAsync<{
    id: number;
    day_id: number | null;
    name: string;
    date: string;
    started_at: string;
    ended_at: string | null;
    notes: string | null;
    icon: string | null;
  }>('SELECT w.*, d.icon FROM workouts w LEFT JOIN program_days d ON d.id = w.day_id WHERE w.id = ?', id);
  if (!row) return null;
  const exerciseRows = await db.getAllAsync<
    ExerciseRow & { we_id: number; rep_min: number | null; rep_max: number | null; plan_rest: number | null; plan_note: string | null }
  >(
    `SELECT we.id AS we_id, we.rep_min, we.rep_max, we.rest_seconds AS plan_rest, we.note AS plan_note, ${EXERCISE_COLUMNS}
     FROM workout_exercises we JOIN exercises e ON e.id = we.exercise_id
     WHERE we.workout_id = ? ORDER BY we.position, we.id`,
    id,
  );
  const setRows = await db.getAllAsync<SetRow>(
    `SELECT s.* FROM workout_sets s JOIN workout_exercises we ON we.id = s.workout_exercise_id
     WHERE we.workout_id = ? ORDER BY s.position, s.id`,
    id,
  );
  // Last time's sets of every exercise, read together rather than one after the other.
  const previousSets = await Promise.all(exerciseRows.map((r) => getLastSets(db, r.id, row.started_at)));
  const exercises: WorkoutExercise[] = [];
  for (const [index, r] of exerciseRows.entries()) {
    const exercise = exerciseFromRow(r);
    const previous = previousSets[index];
    const sets = setRows.filter((s) => s.workout_exercise_id === r.we_id).map(setFromRow);
    const plan = {
      sets: sets.length || DEFAULT_PLAN.sets,
      repMin: r.rep_min ?? DEFAULT_PLAN.repMin,
      repMax: r.rep_max ?? DEFAULT_PLAN.repMax,
    };
    exercises.push({
      id: r.we_id,
      exercise,
      repMin: r.rep_min,
      repMax: r.rep_max,
      restSeconds: r.plan_rest,
      note: r.plan_note,
      sets,
      previous,
      suggestion: suggestionFor(exercise, plan, previous),
    });
  }
  return {
    id: row.id,
    dayId: row.day_id,
    name: row.name,
    date: row.date,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    notes: row.notes,
    exercises,
    icon: dayIcon(row.name, row.icon),
  };
}

/** Adds an exercise at the end, with as many sets as last time (3 the first time). */
export async function addWorkoutExercise(db: SQLiteDatabase, workoutId: number, exerciseId: number): Promise<number> {
  const workout = await db.getFirstAsync<{ started_at: string }>('SELECT started_at FROM workouts WHERE id = ?', workoutId);
  const exercise = await db.getFirstAsync<ExerciseRow>(`SELECT ${EXERCISE_COLUMNS} FROM exercises e WHERE e.id = ?`, exerciseId);
  if (!workout || !exercise) return 0;
  const edge = await db.getFirstAsync<{ first: number | null; p: number | null }>(
    'SELECT MIN(position) AS first, MAX(position) AS p FROM workout_exercises WHERE workout_id = ?',
    workoutId,
  );
  // The warm-up goes first, one tick and no reps, and only once.
  if (isWarmUp(exercise)) {
    const there = await db.getFirstAsync<{ id: number }>('SELECT id FROM workout_exercises WHERE workout_id = ? AND exercise_id = ?', workoutId, exerciseId);
    if (there) return there.id;
    const added = await db.runAsync(
      'INSERT INTO workout_exercises (workout_id, exercise_id, position) VALUES (?, ?, ?)',
      workoutId,
      exerciseId,
      (edge?.first ?? 0) - 1,
    );
    await insertSets(db, added.lastInsertRowId, 1, { weight: null, reps: null }, 0, 'warmup');
    notifyChange('training');
    return added.lastInsertRowId;
  }
  const last = { p: edge?.p ?? null };
  const inserted = await db.runAsync(
    'INSERT INTO workout_exercises (workout_id, exercise_id, position, rep_min, rep_max) VALUES (?, ?, ?, ?, ?)',
    workoutId,
    exerciseId,
    (last?.p ?? -1) + 1,
    DEFAULT_PLAN.repMin,
    DEFAULT_PLAN.repMax,
  );
  const previous = await getLastSets(db, exerciseId, workout.started_at);
  const count = previous.filter((s) => s.type !== 'warmup').length || DEFAULT_PLAN.sets;
  await insertSets(db, inserted.lastInsertRowId, count, targetsOf(suggestionFor(exerciseFromRow(exercise), { ...DEFAULT_PLAN, sets: count }, previous)));
  notifyChange('training');
  return inserted.lastInsertRowId;
}

export async function removeWorkoutExercise(db: SQLiteDatabase, workoutExerciseId: number): Promise<void> {
  await db.runAsync('DELETE FROM workout_exercises WHERE id = ?', workoutExerciseId);
  notifyChange('training');
}

export function reorderWorkoutExercises(db: SQLiteDatabase, ids: readonly number[]): Promise<void> {
  return setOrder(db, 'workout_exercises', ids);
}

export function moveWorkoutExercise(db: SQLiteDatabase, workoutExerciseId: number, direction: -1 | 1): Promise<void> {
  return moveRow(db, 'workout_exercises', 'workout_id', workoutExerciseId, direction);
}

/** The rest after each set of this exercise in this workout. */
export async function setWorkoutExerciseRest(db: SQLiteDatabase, workoutExerciseId: number, seconds: number): Promise<void> {
  await db.runAsync('UPDATE workout_exercises SET rest_seconds = ? WHERE id = ?', seconds, workoutExerciseId);
  notifyChange('training');
}

/** Swaps the exercise (e.g. the machine is taken), keeping the sets already done. */
export async function replaceWorkoutExercise(db: SQLiteDatabase, workoutExerciseId: number, exerciseId: number): Promise<void> {
  await db.runAsync('UPDATE workout_exercises SET exercise_id = ? WHERE id = ?', exerciseId, workoutExerciseId);
  await db.runAsync(
    'UPDATE workout_sets SET target_weight = NULL, target_reps = NULL WHERE workout_exercise_id = ? AND done = 0',
    workoutExerciseId,
  );
  notifyChange('training');
}

/** Adds a set after the last one, suggesting the same load and reps. */
export async function addSet(db: SQLiteDatabase, workoutExerciseId: number): Promise<void> {
  const last = await db.getFirstAsync<SetRow & { position: number }>(
    'SELECT * FROM workout_sets WHERE workout_exercise_id = ? ORDER BY position DESC, id DESC LIMIT 1',
    workoutExerciseId,
  );
  await insertSets(
    db,
    workoutExerciseId,
    1,
    { weight: last?.weight ?? last?.target_weight ?? null, reps: last?.reps ?? last?.target_reps ?? null },
    (last?.position ?? -1) + 1,
  );
  notifyChange('training');
}

export type SetFields = Partial<Pick<LoggedSet, 'type' | 'weight' | 'reps' | 'seconds' | 'rir' | 'done'>> & {
  /** About when it started, when that is known: see `restTimer.endedAt`. */
  startedAt?: string | null;
};

export async function updateSet(db: SQLiteDatabase, setId: number, fields: SetFields): Promise<void> {
  const current = await db.getFirstAsync<SetRow>('SELECT * FROM workout_sets WHERE id = ?', setId);
  if (!current) return;
  const before = setFromRow(current);
  const next = { ...before, ...fields };
  // Leaving a box without changing it: every screen showing the workout would read it all again.
  if (next.type === before.type && next.weight === before.weight && next.reps === before.reps && next.seconds === before.seconds && next.rir === before.rir && next.done === before.done) return;
  await db.runAsync(
    'UPDATE workout_sets SET type = ?, weight = ?, reps = ?, seconds = ?, rir = ?, done = ?, done_at = ?, started_at = ? WHERE id = ?',
    next.type,
    next.weight,
    next.reps,
    next.seconds,
    next.rir,
    next.done ? 1 : 0,
    next.done ? (current.done === 1 ? current.done_at : new Date().toISOString()) : null,
    next.done ? next.startedAt : null,
    setId,
  );
  notifyChange('training');
}

export async function setSetType(db: SQLiteDatabase, setId: number, type: SetType): Promise<void> {
  await updateSet(db, setId, { type });
}

export async function deleteSet(db: SQLiteDatabase, setId: number): Promise<void> {
  await db.runAsync('DELETE FROM workout_sets WHERE id = ?', setId);
  notifyChange('training');
}

/** A finished workout can be renamed: it keeps its day of the program, only the name changes. */
export async function renameWorkout(db: SQLiteDatabase, id: number, name: string): Promise<void> {
  const trimmed = name.trim();
  if (trimmed === '') return;
  await db.runAsync('UPDATE workouts SET name = ? WHERE id = ?', trimmed, id);
  notifyChange('training');
}

export async function updateWorkoutNotes(db: SQLiteDatabase, id: number, notes: string): Promise<void> {
  await db.runAsync('UPDATE workouts SET notes = ? WHERE id = ?', notes.trim() === '' ? null : notes.trim(), id);
  notifyChange('training');
}

/**
 * Ends the workout: sets left unticked and exercises with no sets are dropped. A workout with
 * nothing done is deleted instead. Returns whether it was kept.
 */
export async function finishWorkout(db: SQLiteDatabase, id: number, now = new Date()): Promise<boolean> {
  await db.runAsync(
    `DELETE FROM workout_sets WHERE done = 0 AND workout_exercise_id IN
       (SELECT id FROM workout_exercises WHERE workout_id = ?)`,
    id,
  );
  await db.runAsync(
    `DELETE FROM workout_exercises WHERE workout_id = ?
       AND NOT EXISTS (SELECT 1 FROM workout_sets s WHERE s.workout_exercise_id = workout_exercises.id)`,
    id,
  );
  const left = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM workout_exercises WHERE workout_id = ?', id);
  if ((left?.n ?? 0) === 0) {
    await db.runAsync('DELETE FROM workouts WHERE id = ?', id);
    notifyChange('training', 'settings');
    return false;
  }
  await db.runAsync('UPDATE workouts SET ended_at = ? WHERE id = ?', now.toISOString(), id);
  notifyChange('training', 'settings');
  return true;
}

export async function deleteWorkout(db: SQLiteDatabase, id: number): Promise<void> {
  await db.runAsync('DELETE FROM workouts WHERE id = ?', id);
  notifyChange('training', 'settings');
}

export type WorkoutSummary = {
  id: number;
  name: string;
  icon: DayIcon;
  /** The program day it was started from, if any and still there. */
  dayId: number | null;
  date: DateKey;
  startedAt: string;
  endedAt: string;
  exerciseNames: string[];
  workSets: number;
  tonnage: number;
  times: SetTimeTotals;
  /** Exercises whose best estimated 1RM beat every earlier session, as at the end of the workout. */
  records: number;
};

/** Finished workouts, newest first. */
export async function getWorkoutHistory(db: SQLiteDatabase, limit = 500): Promise<WorkoutSummary[]> {
  const workouts = await db.getAllAsync<{ id: number; name: string; icon: string | null; day_id: number | null; date: string; started_at: string; ended_at: string }>(
    `SELECT w.id, w.name, d.icon, d.id AS day_id, w.date, w.started_at, w.ended_at FROM workouts w LEFT JOIN program_days d ON d.id = w.day_id
     WHERE w.ended_at IS NOT NULL ORDER BY w.started_at DESC LIMIT ?`,
    limit,
  );
  if (workouts.length === 0) return [];
  const ids = workouts.map((w) => w.id);
  const sets = await db.getAllAsync<SetRow & { workout_id: number; exercise_id: number; name: string; position_ex: number }>(
    `SELECT s.*, we.workout_id, we.exercise_id, e.name, we.position AS position_ex
     FROM workout_sets s JOIN workout_exercises we ON we.id = s.workout_exercise_id JOIN exercises e ON e.id = we.exercise_id
     WHERE we.workout_id IN (${ids.map(() => '?').join(', ')}) ORDER BY we.position, s.position`,
    ...ids,
  );
  const records = countRecords(workouts, sets);
  return workouts.map((w) => {
    const own = sets.filter((s) => s.workout_id === w.id);
    const logged = own.map(setFromRow);
    return {
      id: w.id,
      name: w.name,
      icon: dayIcon(w.name, w.icon),
      dayId: w.day_id,
      date: w.date,
      startedAt: w.started_at,
      endedAt: w.ended_at,
      exerciseNames: [...new Set(own.filter((s) => s.type !== 'warmup').map((s) => s.name))],
      workSets: logged.filter(isWorkSet).length,
      tonnage: tonnage(logged),
      times: setTimeTotals(logged),
      records: records.get(w.id) ?? 0,
    };
  });
}

/**
 * The records of each workout, oldest to newest in one pass: an exercise's best estimated 1RM that
 * beats every earlier session of it, as getRecords says for one workout. Only the workouts loaded
 * count as earlier: with the usual limit, all of them.
 */
function countRecords(workouts: readonly { id: number; started_at: string }[], sets: readonly (SetRow & { workout_id: number; exercise_id: number })[]): Map<number, number> {
  const best = new Map<number, number>();
  const counts = new Map<number, number>();
  for (const w of [...workouts].sort((a, b) => a.started_at.localeCompare(b.started_at))) {
    const byExercise = new Map<number, LoggedSet[]>();
    for (const s of sets) {
      if (s.workout_id !== w.id) continue;
      const list = byExercise.get(s.exercise_id) ?? [];
      list.push(setFromRow(s));
      byExercise.set(s.exercise_id, list);
    }
    let count = 0;
    for (const [exercise, list] of byExercise) {
      const now = bestOneRepMax(list);
      if (now === null) continue;
      const before = best.get(exercise) ?? 0;
      if (before > 0 && now > before) count += 1;
      if (now > before) best.set(exercise, now);
    }
    counts.set(w.id, count);
  }
  return counts;
}

export type ExerciseSession = { workoutId: number; date: DateKey; startedAt: string; sets: LoggedSet[]; oneRepMax: number | null };

/** Every finished session of one exercise, newest first, with its best estimated 1RM. */
export async function getExerciseHistory(db: SQLiteDatabase, exerciseId: number): Promise<ExerciseSession[]> {
  const rows = await db.getAllAsync<SetRow & { workout_id: number; date: string; started_at: string }>(
    `SELECT s.*, w.id AS workout_id, w.date, w.started_at
     FROM workout_sets s JOIN workout_exercises we ON we.id = s.workout_exercise_id JOIN workouts w ON w.id = we.workout_id
     WHERE we.exercise_id = ? AND w.ended_at IS NOT NULL ORDER BY w.started_at DESC, s.position`,
    exerciseId,
  );
  const sessions: ExerciseSession[] = [];
  for (const row of rows) {
    let session = sessions[sessions.length - 1];
    if (!session || session.workoutId !== row.workout_id) {
      session = { workoutId: row.workout_id, date: row.date, startedAt: row.started_at, sets: [], oneRepMax: null };
      sessions.push(session);
    }
    session.sets.push(setFromRow(row));
  }
  for (const session of sessions) session.oneRepMax = bestOneRepMax(session.sets);
  return sessions;
}

/**
 * Exercises of this workout whose best estimated 1RM beats every earlier session: the records
 * to celebrate at the end, with the best before.
 */
export async function getRecords(
  db: SQLiteDatabase,
  workoutId: number,
): Promise<{ exercise: Exercise; oneRepMax: number; previous: number }[]> {
  const workout = await getWorkout(db, workoutId);
  if (!workout) return [];
  const records: { exercise: Exercise; oneRepMax: number; previous: number }[] = [];
  for (const ex of workout.exercises) {
    const now = bestOneRepMax(ex.sets);
    if (now === null) continue;
    const earlier = (await getExerciseHistory(db, ex.exercise.id)).filter((s) => s.startedAt < workout.startedAt);
    const before = Math.max(0, ...earlier.map((s) => s.oneRepMax ?? 0));
    if (earlier.length > 0 && before > 0 && now > before) records.push({ exercise: ex.exercise, oneRepMax: now, previous: before });
  }
  return records;
}

/**
 * Exercises whose best estimated 1RM between two dates beats every session before them, with how
 * much it grew: the records of a week, a month or a year, best gain first.
 */
export async function getPeriodRecords(db: SQLiteDatabase, from: DateKey, to: DateKey): Promise<{ exercise: Exercise; gain: number }[]> {
  const rows = await db.getAllAsync<ExerciseRow>(
    `SELECT DISTINCT ${EXERCISE_COLUMNS} FROM workout_exercises we JOIN workouts w ON w.id = we.workout_id JOIN exercises e ON e.id = we.exercise_id
     WHERE w.ended_at IS NOT NULL AND w.date BETWEEN ? AND ?`,
    from,
    to,
  );
  const records: { exercise: Exercise; gain: number }[] = [];
  for (const row of rows) {
    const exercise = exerciseFromRow(row);
    const sessions = await getExerciseHistory(db, exercise.id);
    const before = Math.max(0, ...sessions.filter((s) => s.date < from).map((s) => s.oneRepMax ?? 0));
    const now = Math.max(0, ...sessions.filter((s) => s.date >= from && s.date <= to).map((s) => s.oneRepMax ?? 0));
    if (before > 0 && now > before) records.push({ exercise, gain: now - before });
  }
  return records.sort((a, b) => b.gain - a.gain);
}

/**
 * The exercises trained between two dates, with their weight as steps up to the end of the period
 * (lib/loads) and how much it grew in the period, most trained first: Progressi's "Carichi".
 */
export async function getLoadProgress(
  db: SQLiteDatabase,
  from: DateKey,
  to: DateKey,
  today: DateKey,
): Promise<{ exercise: Exercise; summary: LoadSummary; gain: number; sessions: number }[]> {
  const rows = await db.getAllAsync<ExerciseRow & { n: number }>(
    `SELECT ${EXERCISE_COLUMNS}, COUNT(DISTINCT w.id) AS n FROM workout_exercises we JOIN workouts w ON w.id = we.workout_id JOIN exercises e ON e.id = we.exercise_id
     WHERE w.ended_at IS NOT NULL AND w.date BETWEEN ? AND ? GROUP BY e.id ORDER BY n DESC`,
    from,
    to,
  );
  const out: { exercise: Exercise; summary: LoadSummary; gain: number; sessions: number }[] = [];
  for (const row of rows) {
    const exercise = exerciseFromRow(row);
    if (exercise.kind === 'time') continue;
    const points = loadPoints((await getExerciseHistory(db, exercise.id)).filter((s) => s.date <= to));
    const summary = loadSummary(points, to < today ? to : today);
    if (!summary) continue;
    // From the last weight before the period, or its first one.
    const start = [...points].reverse().find((p) => p.date < from) ?? points.find((p) => p.date >= from);
    out.push({ exercise, summary, gain: summary.current - (start?.kg ?? summary.current), sessions: row.n });
  }
  return out;
}

/** The last finished workout of the same day of the program before this one, to compare with. */
export async function getPreviousOfSameDay(db: SQLiteDatabase, workoutId: number): Promise<Workout | null> {
  const row = await db.getFirstAsync<{ id: number }>(
    `SELECT p.id FROM workouts w JOIN workouts p ON p.day_id = w.day_id
     WHERE w.id = ? AND p.id != w.id AND p.ended_at IS NOT NULL AND p.started_at < w.started_at
     ORDER BY p.started_at DESC LIMIT 1`,
    workoutId,
  );
  return row ? getWorkout(db, row.id) : null;
}

/** Work sets per exercise between two dates, with their muscles, for the weekly volume. */
export async function getWorkSetsBetween(
  db: SQLiteDatabase,
  from: DateKey,
  to: DateKey,
): Promise<{ muscle: Muscle; secondary: Muscle[]; count: number }[]> {
  const rows = await db.getAllAsync<ExerciseRow & { n: number }>(
    `SELECT ${EXERCISE_COLUMNS}, COUNT(s.id) AS n
     FROM workout_sets s JOIN workout_exercises we ON we.id = s.workout_exercise_id
       JOIN workouts w ON w.id = we.workout_id JOIN exercises e ON e.id = we.exercise_id
     WHERE w.ended_at IS NOT NULL AND w.date BETWEEN ? AND ? AND s.done = 1 AND s.type != 'warmup'
     GROUP BY e.id`,
    from,
    to,
  );
  return rows.map((r) => {
    const exercise = exerciseFromRow(r);
    return { muscle: exercise.muscle, secondary: exercise.secondary, count: r.n };
  });
}

/** Work sets of finished workouts between two dates, per exercise and day: for one muscle's details. */
export async function getWorkSetsByDay(
  db: SQLiteDatabase,
  from: DateKey,
  to: DateKey,
): Promise<{ date: DateKey; exercise: Exercise; count: number }[]> {
  const rows = await db.getAllAsync<ExerciseRow & { date: string; n: number }>(
    `SELECT ${EXERCISE_COLUMNS}, w.date, COUNT(s.id) AS n
     FROM workout_sets s JOIN workout_exercises we ON we.id = s.workout_exercise_id
       JOIN workouts w ON w.id = we.workout_id JOIN exercises e ON e.id = we.exercise_id
     WHERE w.ended_at IS NOT NULL AND w.date BETWEEN ? AND ? AND s.done = 1 AND s.type != 'warmup'
     GROUP BY e.id, w.date ORDER BY w.date`,
    from,
    to,
  );
  return rows.map((r) => ({ date: r.date, exercise: exerciseFromRow(r), count: r.n }));
}
