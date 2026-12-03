import { StyleSheet, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { ExerciseKind } from '@/lib/exercises';
import { formatSetShort, setRows, setTrend, summarizeSets, type LoggedSet } from '@/lib/training';

import { AppText } from './app-text';
import { Icon } from './icon';

type Sets = readonly Pick<LoggedSet, 'type' | 'weight' | 'reps' | 'seconds'>[];

/** An exercise done in one line, for a row of the training line: "3 serie · 75–80 kg · 6–8 rip". */
export function SetSummaryLine({ sets, kind }: { sets: Sets; kind: ExerciseKind }) {
  const summary = summarizeSets(sets, kind);
  const parts = [summary.weight ?? summary.time, summary.reps].filter(Boolean);
  return (
    <AppText variant="footnote" tone="textSecondary" numeric numberOfLines={1}>
      {`${summary.count === 1 ? '1 serie' : `${summary.count} serie`}`}
      {parts.length > 0 ? <AppText variant="footnote" weight="600" numeric>{`  ${parts.join('  ·  ')}`}</AppText> : null}
    </AppText>
  );
}

/**
 * Every set of an exercise done, as the table of the workout where they were done: the set, the
 * load and the reps each in a column with its heading. On the right of each set held to the plan,
 * the plan's range as a band and a dot where the reps fell (round 26, option B): inside the band in
 * green, outside in orange. A warm-up set is dimmed with its flame; the set of the record has the
 * cup in place of its number.
 */
export function SetTable({
  sets,
  kind,
  range,
  record = null,
  previous = null,
}: {
  sets: Sets;
  kind: ExerciseKind;
  range: { min: number; max: number } | null;
  /** The index in `sets` of the set that made the record. */
  record?: number | null;
  /** Last time's sets: each work set gets its own beside it, in grey, with ↑ = ↓ (round 27 C). */
  previous?: readonly LoggedSet[] | null;
}) {
  const theme = useTheme();
  const rows = setRows(sets, kind, range);
  const anyLoad = rows.some((row) => row.load !== null);
  const before = (previous ?? []).filter((set) => set.done && set.type !== 'warmup');
  const compared = before.length > 0;
  // Without last time to show, the plan's range as a band.
  const banded = !compared && range !== null && rows.some((row) => row.ranged !== null);
  // Each set's place among the work sets, to find its twin of last time.
  const workIndexes = rows.map((_, index) => rows.slice(0, index).filter((row) => !row.warmUp).length);
  const head = (text: string, style?: object) => (
    <AppText variant="caption" weight="600" tone="textTertiary" style={style}>
      {text}
    </AppText>
  );
  return (
    <View>
      <View style={styles.row}>
        {head('SERIE', styles.set)}
        {kind === 'time' ? head('TEMPO', styles.value) : anyLoad ? head('KG', styles.value) : null}
        {kind === 'time' ? null : head('RIP', styles.value)}
        <View style={styles.note}>
          {compared ? head('L’ALTRA VOLTA') : null}
          {banded && range ? (
            // The range's ends over the band.
            <View style={[styles.band, styles.bandScale]}>
              <AppText variant="caption" tone="textTertiary" numeric style={[styles.bandEnd, { left: bandAt(range.min, range) - 12 }]}>
                {range.min}
              </AppText>
              <AppText variant="caption" tone="textTertiary" numeric style={[styles.bandEnd, { left: bandAt(range.max, range) - 12 }]}>
                {range.max}
              </AppText>
            </View>
          ) : null}
        </View>
      </View>
      {rows.map((row, index) => {
        const tone = row.warmUp ? 'textSecondary' : 'text';
        const isRecord = record === index;
        const was = compared && !row.warmUp ? before[workIndexes[index]] : undefined;
        return (
          <View key={index} style={[styles.row, styles.line, { borderTopColor: theme.separator }]}>
            <View style={styles.set}>
              {row.warmUp ? (
                <Icon name="flame.fill" size={13} tone="warning" />
              ) : isRecord ? (
                <Icon name="trophy.fill" size={14} color={theme.ringCloser} />
              ) : (
                <AppText variant="subhead" weight="600" tone="textSecondary" numeric>
                  {row.badge}
                </AppText>
              )}
            </View>
            {kind === 'time' ? (
              <AppText variant="body" weight="600" numeric tone={tone} style={[styles.value, row.outside !== null && { color: theme.warning }]}>
                {row.time ?? '—'}
              </AppText>
            ) : anyLoad ? (
              <AppText variant="body" weight="600" numeric tone={tone} style={styles.value}>
                {row.load ?? '—'}
              </AppText>
            ) : null}
            {kind === 'time' ? null : (
              <AppText variant="body" weight="600" numeric tone={tone} style={[styles.value, row.outside !== null && { color: theme.warning }]}>
                {row.count ?? '—'}
              </AppText>
            )}
            <View style={styles.note}>
              {compared ? (
                row.warmUp ? null : <WasSet now={sets[index]} was={was} kind={kind} />
              ) : row.ranged !== null && range ? (
                <RangeBand value={row.ranged} range={range} unit={kind === 'time' ? 's' : 'ripetizioni'} />
              ) : row.warmUp ? (
                <AppText variant="footnote" numberOfLines={1} style={{ color: theme.textTertiary }}>
                  riscaldamento
                </AppText>
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const TRENDS = {
  up: { icon: 'arrow.up', tone: 'accent', words: 'meglio' },
  same: { icon: 'equal', tone: 'textSecondary', words: 'uguale' },
  down: { icon: 'arrow.down', tone: 'warning', words: 'meno' },
} as const;

/** The same set of last time, in grey, and a small symbol for how this one compares. */
function WasSet({ now, was, kind }: { now: Sets[number]; was: LoggedSet | undefined; kind: ExerciseKind }) {
  const theme = useTheme();
  if (!was) {
    return (
      <AppText variant="subhead" tone="textTertiary">
        nuova
      </AppText>
    );
  }
  const trend = setTrend(now, was, kind);
  const look = trend ? TRENDS[trend] : null;
  const text = formatSetShort(was, kind).replace('×', ' × ');
  return (
    <View style={styles.was} accessible accessibilityLabel={`L’altra volta ${text}${look ? `, ${look.words}` : ''}`}>
      <AppText variant="subhead" weight="600" numeric tone="textTertiary">
        {text}
      </AppText>
      {look ? (
        <View style={[styles.wasCircle, { backgroundColor: `${theme[look.tone]}26` }]}>
          <Icon name={look.icon} size={10} weight="bold" tone={look.tone} />
        </View>
      ) : (
        <View style={styles.wasCircle} />
      )}
    </View>
  );
}

const BAND_WIDTH = 96;
const DOT = 10;

/** Where a number falls on the band, which shows a little past the range on either side. */
function bandAt(value: number, range: { min: number; max: number }): number {
  const pad = Math.max(2, Math.round((range.max - range.min) * 0.75));
  const from = range.min - pad;
  const to = range.max + pad;
  return ((Math.min(Math.max(value, from), to) - from) / (to - from)) * BAND_WIDTH;
}

/** The plan's range as a band, and a dot where this set fell. */
function RangeBand({ value, range, unit }: { value: number; range: { min: number; max: number }; unit: string }) {
  const theme = useTheme();
  const inside = value >= range.min && value <= range.max;
  const color = inside ? theme.accent : theme.warning;
  return (
    <View
      style={styles.band}
      accessible
      accessibilityLabel={`${value} ${unit}, ${inside ? 'nella scheda' : value < range.min ? 'sotto' : 'sopra'} ${range.min}–${range.max}`}>
      <View style={[styles.bandTrack, { backgroundColor: theme.track }]} />
      <View style={[styles.bandTrack, { left: bandAt(range.min, range), width: bandAt(range.max, range) - bandAt(range.min, range), backgroundColor: `${theme.accent}59` }]} />
      <View style={[styles.bandDot, { left: bandAt(value, range) - DOT / 2, backgroundColor: color }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  line: { minHeight: 38, borderTopWidth: StyleSheet.hairlineWidth },
  set: { width: 40 },
  value: { width: 56, textAlign: 'center' },
  note: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4 },
  band: { width: BAND_WIDTH, height: DOT },
  bandScale: { height: 16 },
  bandEnd: { position: 'absolute', top: 0, width: 24, textAlign: 'center' },
  bandTrack: { position: 'absolute', top: (DOT - 4) / 2, left: 0, right: 0, height: 4, borderRadius: 2 },
  was: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  wasCircle: { width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  bandDot: { position: 'absolute', top: 0, width: DOT, height: DOT, borderRadius: DOT / 2 },
});
