/**
 * Apple Health read directly, where the signature allows it: Fuel installed by the SideStore built
 * with sidestore/patch_healthkit.py keeps the HealthKit entitlement. Everything read goes into
 * health_samples, as what Shortcuts sends does, so the rest of the app reads one table.
 */
import type { SQLiteDatabase } from 'expo-sqlite';
import { Platform } from 'react-native';

import { saveHealthSamples } from '@/db/health';
import { getSetting, setSetting } from '@/db/settings';
import type { HealthKind, HealthSample } from '@/lib/health';

type HK = typeof import('@kingstinct/react-native-healthkit');

/** The library, only on the phone: on the web there is no Health. */
function healthKit(): HK | null {
  if (Platform.OS !== 'ios') return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('@kingstinct/react-native-healthkit') as HK;
  } catch {
    return null;
  }
}

/** Health's quantity types, the unit asked for, and a factor to the app's unit (fractions to %). */
const QUANTITIES: { id: string; kind: HealthKind; unit?: string; scale?: number }[] = [
  { id: 'HKQuantityTypeIdentifierHeartRate', kind: 'heart_rate', unit: 'count/min' },
  { id: 'HKQuantityTypeIdentifierActiveEnergyBurned', kind: 'active_energy', unit: 'kcal' },
  { id: 'HKQuantityTypeIdentifierBasalEnergyBurned', kind: 'resting_energy', unit: 'kcal' },
  { id: 'HKQuantityTypeIdentifierStepCount', kind: 'steps', unit: 'count' },
  { id: 'HKQuantityTypeIdentifierDistanceWalkingRunning', kind: 'distance', unit: 'km' },
  { id: 'HKQuantityTypeIdentifierAppleExerciseTime', kind: 'exercise_minutes', unit: 'min' },
  { id: 'HKQuantityTypeIdentifierAppleStandTime', kind: 'stand_minutes', unit: 'min' },
  { id: 'HKQuantityTypeIdentifierFlightsClimbed', kind: 'flights', unit: 'count' },
  { id: 'HKQuantityTypeIdentifierRestingHeartRate', kind: 'resting_heart_rate', unit: 'count/min' },
  { id: 'HKQuantityTypeIdentifierWalkingHeartRateAverage', kind: 'walking_heart_rate', unit: 'count/min' },
  { id: 'HKQuantityTypeIdentifierHeartRateVariabilitySDNN', kind: 'hrv', unit: 'ms' },
  { id: 'HKQuantityTypeIdentifierOxygenSaturation', kind: 'oxygen', unit: '%', scale: 100 },
  { id: 'HKQuantityTypeIdentifierRespiratoryRate', kind: 'respiratory_rate', unit: 'count/min' },
  { id: 'HKQuantityTypeIdentifierVO2Max', kind: 'vo2max' },
  { id: 'HKQuantityTypeIdentifierAppleSleepingWristTemperature', kind: 'wrist_temperature', unit: 'degC' },
  { id: 'HKQuantityTypeIdentifierBodyMass', kind: 'weight', unit: 'kg' },
  { id: 'HKQuantityTypeIdentifierBodyFatPercentage', kind: 'body_fat', unit: '%', scale: 100 },
];

const SLEEP = 'HKCategoryTypeIdentifierSleepAnalysis';
const MINDFUL = 'HKCategoryTypeIdentifierMindfulSession';
const WORKOUT = 'HKWorkoutTypeIdentifier';

/** HKCategoryValueSleepAnalysis, as the words lib/health's sleepStage reads. */
const SLEEP_WORDS: Record<number, string> = { 0: 'In Bed', 1: 'Asleep', 2: 'Awake', 3: 'Core', 4: 'Deep', 5: 'REM' };

/** How far back the first reading goes: enough for the patterns, not the whole history. */
const FIRST_DAYS = 30;

export type HealthKitState = 'unavailable' | 'not-asked' | 'connected';

export async function healthKitState(db: SQLiteDatabase): Promise<HealthKitState> {
  const hk = healthKit();
  if (!hk) return 'unavailable';
  try {
    if (!hk.isHealthDataAvailable()) return 'unavailable';
  } catch {
    return 'unavailable';
  }
  const saved = await getSetting(db, 'healthKit');
  return saved?.asked ? 'connected' : 'not-asked';
}

/** Why connecting failed, in words: a signature without HealthKit says so in its error. */
export function healthKitFailure(e: unknown): string {
  const text = e instanceof Error ? e.message : String(e);
  if (/entitlement/i.test(text)) {
    return 'Questa installazione di Fuel non ha il permesso di Salute: serve SideStore con HealthKit, poi reinstalla Fuel da lì.';
  }
  return `Salute non ha risposto (${text.slice(0, 120)}).`;
}

/** Asks Health for what Fuel reads: Health shows its own sheet, once. Throws when not allowed. */
export async function connectHealthKit(db: SQLiteDatabase): Promise<void> {
  const hk = healthKit();
  if (!hk) throw new Error('Salute non è disponibile qui');
  await hk.requestAuthorization({
    toRead: [...QUANTITIES.map((q) => q.id), SLEEP, MINDFUL, WORKOUT] as never,
  });
  const saved = await getSetting(db, 'healthKit');
  await setSetting(db, 'healthKit', { asked: true, readTo: saved?.readTo ?? {} });
}

let running: Promise<number> | null = null;

/**
 * Reads what is new in Health since the last time, kind by kind, into health_samples. A little
 * overlap each time: samples written late (the Watch syncs in bursts) are not missed, and the
 * table keeps each one once. Returns how many samples are new.
 */
export function syncHealthKit(db: SQLiteDatabase): Promise<number> {
  running ??= run(db).finally(() => {
    running = null;
  });
  return running;
}

async function run(db: SQLiteDatabase): Promise<number> {
  const hk = healthKit();
  const saved = await getSetting(db, 'healthKit');
  if (!hk || !saved?.asked) return 0;
  const readTo = { ...saved.readTo };
  const now = new Date();
  const from = (key: string) => {
    const last = readTo[key] ? new Date(readTo[key]) : null;
    return last ? new Date(last.getTime() - 6 * 3_600_000) : new Date(now.getTime() - FIRST_DAYS * 86_400_000);
  };
  let added = 0;

  for (const q of QUANTITIES) {
    try {
      const samples = await hk.queryQuantitySamples(q.id as never, {
        limit: 0,
        ascending: true,
        filter: { date: { startDate: from(q.id), endDate: now } },
        ...(q.unit ? { unit: q.unit as never } : {}),
      });
      const rows: HealthSample[] = samples.map((s) => ({
        start: new Date(s.startDate).toISOString(),
        end: new Date(s.endDate).toISOString(),
        value: s.quantity * (q.scale ?? 1),
        text: null,
      }));
      added += await saveHealthSamples(db, q.kind, rows);
      readTo[q.id] = now.toISOString();
    } catch {
      // Not allowed, or not on this phone: the others go on.
    }
  }

  for (const [id, kind] of [
    [SLEEP, 'sleep'],
    [MINDFUL, 'mindful'],
  ] as const) {
    try {
      const samples = await hk.queryCategorySamples(id as never, {
        limit: 0,
        ascending: true,
        filter: { date: { startDate: from(id), endDate: now } },
      });
      const rows: HealthSample[] = samples.map((s) => {
        const start = new Date(s.startDate);
        const end = new Date(s.endDate);
        return {
          start: start.toISOString(),
          end: end.toISOString(),
          // Sleep is a stage; a mindful session is its minutes.
          value: kind === 'mindful' ? (end.getTime() - start.getTime()) / 60_000 : null,
          text: kind === 'sleep' ? (SLEEP_WORDS[Number(s.value)] ?? String(s.value)) : null,
        };
      });
      added += await saveHealthSamples(db, kind, rows);
      readTo[id] = now.toISOString();
    } catch {
      // As above.
    }
  }

  try {
    const workouts = await hk.queryWorkoutSamples({
      limit: 0,
      ascending: true,
      filter: { date: { startDate: from(WORKOUT), endDate: now } },
    });
    const rows: HealthSample[] = workouts.map((w) => ({
      start: new Date(w.startDate).toISOString(),
      end: new Date(w.endDate).toISOString(),
      value: w.totalEnergyBurned ? kcalOf(w.totalEnergyBurned) : null,
      text: hk.WorkoutActivityType[w.workoutActivityType] ?? String(w.workoutActivityType),
    }));
    added += await saveHealthSamples(db, 'workouts', rows);
    readTo[WORKOUT] = now.toISOString();
  } catch {
    // As above.
  }

  await setSetting(db, 'healthKit', { asked: true, readTo });
  return added;
}

/** A workout's energy in kcal, whatever unit Health gave it in. */
function kcalOf(q: { quantity: number; unit: string }): number {
  return /kj/i.test(q.unit) ? q.quantity / 4.184 : q.quantity;
}
