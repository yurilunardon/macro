import type { SQLiteDatabase } from 'expo-sqlite';

import { HEALTH_KINDS, type HealthKind, type HealthSample } from '@/lib/health';

import { notifyChange } from './live';

/** Saves what Shortcuts sent; a sample already there is left as it is. Returns how many are new. */
export async function saveHealthSamples(db: SQLiteDatabase, kind: HealthKind, samples: readonly HealthSample[]): Promise<number> {
  if (samples.length === 0) return 0;
  const now = new Date().toISOString();
  let added = 0;
  await db.withExclusiveTransactionAsync(async (tx) => {
    const statement = await tx.prepareAsync(
      'INSERT OR IGNORE INTO health_samples (kind, start, end, value, text, received_at) VALUES (?, ?, ?, ?, ?, ?)',
    );
    try {
      for (const s of samples) {
        // NULL never equals NULL in a key: an empty text keeps the samples without words unique.
        const result = await statement.executeAsync([kind, s.start, s.end, s.value, s.text ?? '', now]);
        added += result.changes;
      }
    } finally {
      await statement.finalizeAsync();
    }
  });
  if (added > 0) notifyChange('body');
  return added;
}

export type HealthKindStatus = {
  kind: HealthKind;
  count: number;
  /** The newest sample's end, and when something last arrived. */
  latest: string;
  receivedAt: string;
  /** The newest value, as it came. */
  value: number | null;
  text: string | null;
};

/** What has arrived so far, for each kind of data. */
export async function getHealthStatus(db: SQLiteDatabase): Promise<HealthKindStatus[]> {
  const rows = await db.getAllAsync<{ kind: string; count: number; latest: string; received_at: string }>(
    'SELECT kind, COUNT(*) AS count, MAX(end) AS latest, MAX(received_at) AS received_at FROM health_samples GROUP BY kind',
  );
  const out: HealthKindStatus[] = [];
  for (const row of rows) {
    if (!(row.kind in HEALTH_KINDS)) continue;
    const last = await db.getFirstAsync<{ value: number | null; text: string }>(
      'SELECT value, text FROM health_samples WHERE kind = ? ORDER BY end DESC LIMIT 1',
      row.kind,
    );
    out.push({
      kind: row.kind as HealthKind,
      count: row.count,
      latest: row.latest,
      receivedAt: row.received_at,
      value: last?.value ?? null,
      text: last?.text ? last.text : null,
    });
  }
  return out;
}

export type WorkoutHealth = { activeKcal: number | null; avgHeartRate: number | null; maxHeartRate: number | null; samples: number };

/**
 * What the Watch measured between two moments: the active energy burned (each sample counted for
 * the part of it inside), and the heart rate, average and highest.
 */
export async function getHealthBetween(db: SQLiteDatabase, from: string, to: string): Promise<WorkoutHealth> {
  const [energy, heart] = await Promise.all([
    db.getAllAsync<{ start: string; end: string; value: number }>(
      `SELECT start, end, value FROM health_samples WHERE kind = 'active_energy' AND value IS NOT NULL AND end > ? AND start < ?`,
      from,
      to,
    ),
    db.getFirstAsync<{ avg: number | null; max: number | null; n: number }>(
      `SELECT AVG(value) AS avg, MAX(value) AS max, COUNT(*) AS n FROM health_samples
       WHERE kind = 'heart_rate' AND value IS NOT NULL AND start >= ? AND start <= ?`,
      from,
      to,
    ),
  ]);
  const a = Date.parse(from);
  const b = Date.parse(to);
  let kcal = 0;
  for (const e of energy) {
    const s = Date.parse(e.start);
    const t = Date.parse(e.end);
    const span = Math.max(t - s, 1);
    const inside = Math.max(0, Math.min(t, b) - Math.max(s, a));
    kcal += t === s ? e.value : (e.value * inside) / span;
  }
  return {
    activeKcal: energy.length > 0 ? kcal : null,
    avgHeartRate: heart?.avg ?? null,
    maxHeartRate: heart?.max ?? null,
    samples: (heart?.n ?? 0) + energy.length,
  };
}
