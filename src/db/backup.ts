import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import type { SQLiteDatabase } from 'expo-sqlite';

import {
  BACKUP_APP,
  BACKUP_VERSION,
  BackupFormatError,
  backupFileName,
  parseBackup,
  type BackupData,
  type DayExerciseRow,
  type DayTypeRow,
  type EntryRow,
  type ExerciseRow,
  type FoodRow,
  type MeasurementRow,
  type ProgramDayRow,
  type ProgramRow,
  type RecipeIngredientRow,
  type RecipeRow,
  type SavedMealItemRow,
  type SavedMealRow,
  type SettingRow,
  type WeightRow,
  type ActivityPlanRow,
  type ActivityRow,
  type ActivityTypeRow,
  type SupplementDayRow,
  type SupplementDoseRow,
  type SupplementPackageRow,
  type SupplementPurchaseRow,
  type SupplementRow,
  type WorkoutExerciseRow,
  type WorkoutRow,
  type WorkoutSetRow,
} from '@/lib/backup';

import { seedActivityTypes } from './calendar';
import { giveSupplementsTheirTimes } from './plan';
import { refreshExerciseSearchText, seedExercises } from './exercises';
import { refreshSearchText } from './foods';
import { seedGenericFoods } from './generic';
import { notifyChange } from './live';
import { setSetting } from './settings';

const FOOD_COLUMNS = [
  'id', 'barcode', 'name', 'brand', 'unit', 'kcal', 'protein', 'carbs', 'fat', 'sugars', 'fiber', 'sat_fat',
  'salt', 'serving_size', 'serving_label', 'image_url', 'source', 'favorite', 'created_at', 'updated_at', 'ref',
  'category',
] as const satisfies readonly (keyof FoodRow)[];

const ENTRY_COLUMNS = [
  'id', 'date', 'meal', 'food_id', 'name', 'brand', 'unit', 'quantity', 'kcal', 'protein', 'carbs', 'fat',
  'sugars', 'fiber', 'sat_fat', 'salt', 'created_at',
] as const satisfies readonly (keyof EntryRow)[];

const NUTRIENT_COLUMNS = ['kcal', 'protein', 'carbs', 'fat', 'sugars', 'fiber', 'sat_fat', 'salt'] as const;

const RECIPE_COLUMNS = ['food_id', 'cooked_weight', 'servings'] as const satisfies readonly (keyof RecipeRow)[];

const RECIPE_INGREDIENT_COLUMNS = [
  'id', 'recipe_id', 'position', 'food_id', 'name', 'brand', 'unit', 'quantity', 'cook_factor', ...NUTRIENT_COLUMNS,
] as const satisfies readonly (keyof RecipeIngredientRow)[];

const SAVED_MEAL_COLUMNS = ['id', 'name', 'created_at'] as const satisfies readonly (keyof SavedMealRow)[];

const SAVED_MEAL_ITEM_COLUMNS = [
  'id', 'saved_meal_id', 'position', 'food_id', 'name', 'brand', 'unit', 'quantity', ...NUTRIENT_COLUMNS,
] as const satisfies readonly (keyof SavedMealItemRow)[];

const EXERCISE_COLUMNS = [
  'id', 'ref', 'name', 'name_en', 'muscle', 'secondary', 'equipment', 'kind', 'track_rir', 'rest_seconds', 'note', 'archived',
  'created_at',
] as const satisfies readonly (keyof ExerciseRow)[];
const PROGRAM_COLUMNS = ['id', 'name', 'notes', 'active', 'created_at'] as const satisfies readonly (keyof ProgramRow)[];
const PROGRAM_DAY_COLUMNS = ['id', 'program_id', 'name', 'position', 'icon'] as const satisfies readonly (keyof ProgramDayRow)[];
const DAY_EXERCISE_COLUMNS = [
  'id', 'day_id', 'exercise_id', 'position', 'sets', 'rep_min', 'rep_max', 'rest_seconds', 'note',
] as const satisfies readonly (keyof DayExerciseRow)[];
const WORKOUT_COLUMNS = [
  'id', 'day_id', 'name', 'date', 'started_at', 'ended_at', 'notes',
] as const satisfies readonly (keyof WorkoutRow)[];
const WORKOUT_EXERCISE_COLUMNS = [
  'id', 'workout_id', 'exercise_id', 'position', 'rep_min', 'rep_max', 'rest_seconds', 'note',
] as const satisfies readonly (keyof WorkoutExerciseRow)[];
const WORKOUT_SET_COLUMNS = [
  'id', 'workout_exercise_id', 'position', 'type', 'weight', 'reps', 'seconds', 'rir', 'target_weight', 'target_reps',
  'done', 'done_at', 'started_at',
] as const satisfies readonly (keyof WorkoutSetRow)[];

const ACTIVITY_TYPE_COLUMNS = [
  'id', 'ref', 'name', 'symbol', 'color', 'minutes', 'position', 'archived', 'created_at', 'kcal_per_hour',
] as const satisfies readonly (keyof ActivityTypeRow)[];
const ACTIVITY_PLAN_COLUMNS = [
  'id', 'type_id', 'weekdays', 'time', 'minutes', 'day_id', 'note', 'start_date', 'end_date', 'created_at',
] as const satisfies readonly (keyof ActivityPlanRow)[];
const ACTIVITY_COLUMNS = [
  'id', 'type_id', 'plan_id', 'date', 'time', 'minutes', 'day_id', 'note', 'status', 'created_at',
  'source_uid',
  'title',
  'location',
  'map_url',
] as const satisfies readonly (keyof ActivityRow)[];
const SUPPLEMENT_COLUMNS = [
  'id', 'name', 'dose', 'unit', 'times_per_day', 'schedule', 'weekdays', 'moment', 'reminder', 'contents', 'note',
  'package_amount', 'package_price', 'position', 'archived', 'started_on', 'created_at',
  'times',
  'every_days',
  'once_on',
  'remind',
  'kcal',
  'protein',
  'carbs',
  'fat',
] as const satisfies readonly (keyof SupplementRow)[];
const SUPPLEMENT_DOSE_COLUMNS = ['supplement_id', 'date', 'dose_index', 'taken_at'] as const satisfies readonly (keyof SupplementDoseRow)[];
const SUPPLEMENT_DAY_COLUMNS = ['supplement_id', 'date', 'dose_index', 'time', 'skipped'] as const satisfies readonly (keyof SupplementDayRow)[];
const SUPPLEMENT_PURCHASE_COLUMNS = [
  'id', 'supplement_id', 'date', 'amount', 'price', 'created_at',
] as const satisfies readonly (keyof SupplementPurchaseRow)[];

function select(columns: readonly string[], table: string, order: string): string {
  return `SELECT ${columns.join(', ')} FROM ${table} ORDER BY ${order}`;
}

export async function readBackup(db: SQLiteDatabase): Promise<BackupData> {
  return {
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    foods: await db.getAllAsync<FoodRow>(select(FOOD_COLUMNS, 'foods', 'id')),
    entries: await db.getAllAsync<EntryRow>(select(ENTRY_COLUMNS, 'entries', 'id')),
    weights: await db.getAllAsync<WeightRow>('SELECT date, kg, logged_at FROM weights ORDER BY date'),
    // These describe this phone, not the data.
    settings: await db.getAllAsync<SettingRow>(
      `SELECT key, value FROM settings WHERE key NOT IN ('lastBackupAt', 'genericFoodsVersion', 'exercisesVersion')`,
    ),
    recipes: await db.getAllAsync<RecipeRow>(select(RECIPE_COLUMNS, 'recipes', 'food_id')),
    recipe_ingredients: await db.getAllAsync<RecipeIngredientRow>(
      select(RECIPE_INGREDIENT_COLUMNS, 'recipe_ingredients', 'id'),
    ),
    saved_meals: await db.getAllAsync<SavedMealRow>(select(SAVED_MEAL_COLUMNS, 'saved_meals', 'id')),
    saved_meal_items: await db.getAllAsync<SavedMealItemRow>(
      select(SAVED_MEAL_ITEM_COLUMNS, 'saved_meal_items', 'id'),
    ),
    day_types: await db.getAllAsync<DayTypeRow>('SELECT date, type FROM day_types ORDER BY date'),
    measurements: await db.getAllAsync<MeasurementRow>('SELECT date, kind, value FROM measurements ORDER BY date, kind'),
    exercises: await db.getAllAsync<ExerciseRow>(select(EXERCISE_COLUMNS, 'exercises', 'id')),
    // A template being looked at is not one of the user's programs; its days are dropped with it.
    programs: await db.getAllAsync<ProgramRow>(select(PROGRAM_COLUMNS, 'programs WHERE draft = 0', 'id')),
    program_days: await db.getAllAsync<ProgramDayRow>(select(PROGRAM_DAY_COLUMNS, 'program_days', 'id')),
    day_exercises: await db.getAllAsync<DayExerciseRow>(select(DAY_EXERCISE_COLUMNS, 'day_exercises', 'id')),
    workouts: await db.getAllAsync<WorkoutRow>(select(WORKOUT_COLUMNS, 'workouts', 'id')),
    workout_exercises: await db.getAllAsync<WorkoutExerciseRow>(select(WORKOUT_EXERCISE_COLUMNS, 'workout_exercises', 'id')),
    workout_sets: await db.getAllAsync<WorkoutSetRow>(select(WORKOUT_SET_COLUMNS, 'workout_sets', 'id')),
    activity_types: await db.getAllAsync<ActivityTypeRow>(select(ACTIVITY_TYPE_COLUMNS, 'activity_types', 'id')),
    activity_plans: await db.getAllAsync<ActivityPlanRow>(select(ACTIVITY_PLAN_COLUMNS, 'activity_plans', 'id')),
    activities: await db.getAllAsync<ActivityRow>(select(ACTIVITY_COLUMNS, 'activities', 'id')),
    supplements: await db.getAllAsync<SupplementRow>(select(SUPPLEMENT_COLUMNS, 'supplements', 'id')),
    supplement_doses: await db.getAllAsync<SupplementDoseRow>(select(SUPPLEMENT_DOSE_COLUMNS, 'supplement_doses', 'date, supplement_id, dose_index')),
    supplement_day: await db.getAllAsync<SupplementDayRow>(select(SUPPLEMENT_DAY_COLUMNS, 'supplement_day', 'date, supplement_id, dose_index')),
    supplement_purchases: await db.getAllAsync<SupplementPurchaseRow>(select(SUPPLEMENT_PURCHASE_COLUMNS, 'supplement_purchases', 'id')),
    supplement_packages: await db.getAllAsync<SupplementPackageRow>(
      'SELECT supplement_id, from_date, amount, price FROM supplement_packages ORDER BY supplement_id, from_date',
    ),
  };
}

/** Writes a backup file and opens the share sheet, where "Salva su File" puts it in iCloud Drive. */
export async function shareBackup(db: SQLiteDatabase): Promise<'shared' | 'unavailable'> {
  if (!(await Sharing.isAvailableAsync())) return 'unavailable';
  const now = new Date();
  const data = await readBackup(db);
  const file = new File(Paths.cache, backupFileName(now));
  file.create({ overwrite: true });
  await file.write(JSON.stringify(data));
  await Sharing.shareAsync(file.uri, { mimeType: 'application/json', UTI: 'public.json' });
  await setSetting(db, 'lastBackupAt', now.toISOString());
  return 'shared';
}

async function insertRows<T extends Record<string, unknown>>(
  db: SQLiteDatabase,
  table: string,
  columns: readonly (keyof T & string)[],
  rows: readonly T[],
): Promise<void> {
  if (rows.length === 0) return;
  const statement = await db.prepareAsync(
    `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
  );
  try {
    for (const row of rows) {
      await statement.executeAsync(columns.map((c) => row[c] as string | number | null));
    }
  } finally {
    await statement.finalizeAsync();
  }
}

/**
 * Replaces everything in the database with the backup, in one transaction: all or nothing.
 * Basic foods missing from the backup (for example in an old one) are added back afterwards.
 */
export async function restoreBackup(db: SQLiteDatabase, backup: BackupData): Promise<void> {
  await db.withExclusiveTransactionAsync(async (tx) => {
    // Children before parents, so foreign keys never point at a missing row.
    await tx.execAsync(`
      DELETE FROM supplement_doses; DELETE FROM supplement_day; DELETE FROM supplement_purchases; DELETE FROM supplement_packages; DELETE FROM supplements;
      DELETE FROM activities; DELETE FROM activity_plans; DELETE FROM activity_types;
      DELETE FROM saved_meal_items; DELETE FROM saved_meals;
      DELETE FROM recipe_ingredients; DELETE FROM recipes;
      DELETE FROM entries; DELETE FROM foods;
      DELETE FROM weights; DELETE FROM day_types; DELETE FROM measurements;
      DELETE FROM workout_sets; DELETE FROM workout_exercises; DELETE FROM workouts;
      DELETE FROM day_exercises; DELETE FROM program_days; DELETE FROM programs; DELETE FROM exercises;
      DELETE FROM settings;
    `);
    await insertRows<FoodRow>(tx, 'foods', FOOD_COLUMNS, backup.foods);
    await insertRows<RecipeRow>(tx, 'recipes', RECIPE_COLUMNS, backup.recipes);
    await insertRows<RecipeIngredientRow>(tx, 'recipe_ingredients', RECIPE_INGREDIENT_COLUMNS, backup.recipe_ingredients);
    await insertRows<EntryRow>(tx, 'entries', ENTRY_COLUMNS, backup.entries);
    await insertRows<SavedMealRow>(tx, 'saved_meals', SAVED_MEAL_COLUMNS, backup.saved_meals);
    await insertRows<SavedMealItemRow>(tx, 'saved_meal_items', SAVED_MEAL_ITEM_COLUMNS, backup.saved_meal_items);
    await insertRows<WeightRow>(tx, 'weights', ['date', 'kg', 'logged_at'], backup.weights);
    await insertRows<DayTypeRow>(tx, 'day_types', ['date', 'type'], backup.day_types);
    await insertRows<MeasurementRow>(tx, 'measurements', ['date', 'kind', 'value'], backup.measurements);
    await insertRows<ExerciseRow>(tx, 'exercises', EXERCISE_COLUMNS, backup.exercises);
    await insertRows<ProgramRow>(tx, 'programs', PROGRAM_COLUMNS, backup.programs);
    await insertRows<ProgramDayRow>(tx, 'program_days', PROGRAM_DAY_COLUMNS, backup.program_days);
    await insertRows<DayExerciseRow>(tx, 'day_exercises', DAY_EXERCISE_COLUMNS, backup.day_exercises);
    await insertRows<WorkoutRow>(tx, 'workouts', WORKOUT_COLUMNS, backup.workouts);
    await insertRows<WorkoutExerciseRow>(tx, 'workout_exercises', WORKOUT_EXERCISE_COLUMNS, backup.workout_exercises);
    await insertRows<WorkoutSetRow>(tx, 'workout_sets', WORKOUT_SET_COLUMNS, backup.workout_sets);
    await insertRows<ActivityTypeRow>(tx, 'activity_types', ACTIVITY_TYPE_COLUMNS, backup.activity_types);
    await insertRows<ActivityPlanRow>(tx, 'activity_plans', ACTIVITY_PLAN_COLUMNS, backup.activity_plans);
    await insertRows<ActivityRow>(tx, 'activities', ACTIVITY_COLUMNS, backup.activities);
    await insertRows<SupplementRow>(tx, 'supplements', SUPPLEMENT_COLUMNS, backup.supplements);
    await insertRows<SupplementDoseRow>(tx, 'supplement_doses', SUPPLEMENT_DOSE_COLUMNS, backup.supplement_doses);
    await insertRows<SupplementDayRow>(tx, 'supplement_day', SUPPLEMENT_DAY_COLUMNS, backup.supplement_day);
    await insertRows<SupplementPurchaseRow>(tx, 'supplement_purchases', SUPPLEMENT_PURCHASE_COLUMNS, backup.supplement_purchases);
    await insertRows<SupplementPackageRow>(tx, 'supplement_packages', ['supplement_id', 'from_date', 'amount', 'price'], backup.supplement_packages);
    // A backup from before version 12: each supplement's package, in use from its first day.
    if (backup.version < 12) {
      await tx.execAsync(`INSERT OR IGNORE INTO supplement_packages (supplement_id, from_date, amount, price)
        SELECT id, started_on, package_amount, package_price FROM supplements WHERE package_amount > 0 AND package_price IS NOT NULL;`);
    }
    await insertRows<SettingRow>(tx, 'settings', ['key', 'value'], backup.settings);
    await refreshSearchText(tx);
    await refreshExerciseSearchText(tx);
  });
  await seedGenericFoods(db, { force: true });
  await seedExercises(db, { force: true });
  await seedActivityTypes(db);
  await giveSupplementsTheirTimes(db);
  notifyChange();
}

export type PickedBackup = { backup: BackupData; fileName: string };

/** Lets the user pick a backup file and validates it. Returns null if they cancel. */
export async function pickBackup(): Promise<PickedBackup | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['application/json', 'text/plain'],
    copyToCacheDirectory: true,
  });
  if (result.canceled) return null;
  const asset = result.assets[0];
  let json: unknown;
  try {
    json = JSON.parse(await new File(asset.uri).text());
  } catch {
    throw new BackupFormatError('Il file non è un JSON valido');
  }
  return { backup: parseBackup(json), fileName: asset.name };
}
