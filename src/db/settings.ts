import type { SQLiteDatabase } from 'expo-sqlite';

import type { CoachDaily, CoachMessage, CoachNote, CoachProfile, CoachWeek, CoachWorkoutNote } from '@/lib/coach';
import type { CoachSupplementDay } from '@/lib/coach-supplements';
import { DEFAULT_TARGETS, type Profile, type Targets } from '@/lib/goals';
import type { DateKey } from '@/lib/dates';
import { resolveLimits, type NutrientLimits } from '@/lib/limits';
import type { WorkHours } from '@/lib/calendar';
import type { WeighInPlan } from '@/lib/plan';
import type { ReminderSettings } from '@/lib/reminders';

import { notifyChange } from './live';

export type RestAlert = 'silent' | 'vibrate' | 'sound';

/** Settings are stored as JSON values under these keys. */
type SettingsMap = {
  targets: Targets;
  profile: Profile;
  /** Present when rest days have their own targets; `targets` is then for training days. */
  restTargets: Targets;
  /** Days of the week (Date.getDay(), 0 = Sunday) that are training days. */
  trainingWeekdays: number[];
  /** Weight to reach, in kg, for the forecast on the weight page. */
  goalWeight: number;
  reminders: ReminderSettings;
  lastBackupAt: string;
  /** Which version of the shipped basic foods has been added to this phone. */
  genericFoodsVersion: number;
  /** Which version of the shipped exercise library has been added to this phone. */
  exercisesVersion: number;
  /**
   * End of a rest with the phone locked: a banner only, a vibration (the banner with a sound of
   * silence, which iOS plays as its vibration), or the system sound. Missing means a vibration.
   */
  restAlert: RestAlert;
  /** Three ticks and a chime in the headphones (never the speaker) as a rest ends. Missing means on. */
  restCues: boolean;
  /** Which name of the exercises comes first. */
  exerciseNames: 'en' | 'it';
  /** The day picked as the next workout, until a workout starts after `chosenAt`. */
  nextDay: { dayId: number; chosenAt: string };
  /** The month whose report was opened or dismissed from the calendar, "YYYY-MM". */
  reportSeen: string;
  /** Meals folded in the diary. */
  collapsedMeals: ('breakfast' | 'lunch' | 'dinner' | 'snack')[];
  /** When to weigh in, when changed from every morning. */
  weighInPlan: WeighInPlan;
  /** When the user is at work, when changed from the usual hours. */
  workHours: WorkHours;
  /** The team's published calendar the matches come from. */
  feed: Feed;
  /** Which version of the starting plan was put in the calendar. */
  planSeeded: number;
  /** The day the calendar asks to look the plan over again. */
  planReviewOn: DateKey;
  /** How many times the offer of a warm-up was turned down in a row: it stops asking after a few. */
  warmUpSkips: number;
  /** The daily ceilings on sugars, saturated fat and salt, when changed from the usual ones. */
  nutrientLimits: Partial<NutrientLimits>;
  /** What the coach learned about the user and keeps for every question. */
  coachNotes: CoachNote[];
  /** The conversation with the coach, the last ones. */
  coachChat: CoachMessage[];
  /** The user's card the coach keeps, field by field. */
  coachProfile: CoachProfile;
  /** The weekly analyses, newest first. */
  coachWeeks: CoachWeek[];
  /** The coach's sentence for today. */
  coachDaily: CoachDaily;
  /** The coach's comments on the last workouts, newest first. */
  coachWorkouts: CoachWorkoutNote[];
  /** The last supplements moved by the coach for a day, kept to undo them; null once undone. */
  coachSupplementDay: CoachSupplementDay | null;
  /** Apple Health read directly (HealthKit): asked once, and up to when each kind was read. */
  healthKit: { asked: boolean; readTo: Record<string, string> } | null;
};

/** A published calendar followed, and how the last reading went. */
export type Feed = {
  url: string;
  /** The calendar's own name, e.g. the team's. */
  name: string | null;
  /** ISO date and time of the last good reading. */
  syncedAt: string | null;
  /** Why the last reading failed; null if it went well. */
  error: string | null;
  /** The weekly plan of the matches gave way to this calendar. */
  tookOver: boolean;
};

export type SettingKey = keyof SettingsMap;

export async function getSetting<K extends SettingKey>(db: SQLiteDatabase, key: K): Promise<SettingsMap[K] | null> {
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE key = ?', key);
  if (!row) return null;
  try {
    return JSON.parse(row.value) as SettingsMap[K];
  } catch {
    return null;
  }
}

export async function setSetting<K extends SettingKey>(db: SQLiteDatabase, key: K, value: SettingsMap[K]): Promise<void> {
  await db.runAsync(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
    key,
    JSON.stringify(value),
  );
  notifyChange('settings');
}

/** Targets plus whether the user has set them (otherwise defaults are shown). */
export async function getTargets(db: SQLiteDatabase): Promise<{ targets: Targets; isDefault: boolean }> {
  const targets = await getSetting(db, 'targets');
  return targets ? { targets, isDefault: false } : { targets: DEFAULT_TARGETS, isDefault: true };
}

export async function getLimits(db: SQLiteDatabase): Promise<NutrientLimits> {
  return resolveLimits(await getSetting(db, 'nutrientLimits'));
}

export async function deleteSetting(db: SQLiteDatabase, key: SettingKey): Promise<void> {
  await db.runAsync('DELETE FROM settings WHERE key = ?', key);
  notifyChange('settings');
}
