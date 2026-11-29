import { StyleSheet, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { ExerciseKind } from '@/lib/exercises';
import { setRows, summarizeSets, type LoggedSet } from '@/lib/training';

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
 * load and the reps each in a column with its heading, numbers lined up on the right. A warm-up set
 * is dimmed with its flame; what was off the plan, or the set of a record, is said on the right.
 */
export function SetTable({
  sets,
  kind,
  range,
  record = null,
}: {
  sets: Sets;
  kind: ExerciseKind;
  range: { min: number; max: number } | null;
  /** The index in `sets` of the set that made the record. */
  record?: number | null;
}) {
  const theme = useTheme();
  const rows = setRows(sets, kind, range);
  const anyLoad = rows.some((row) => row.load !== null);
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
        <View style={styles.note} />
      </View>
      {rows.map((row, index) => {
        const note =
          row.outside && range
            ? { text: `${row.outside === 'above' ? 'sopra' : 'sotto'} ${range.min}–${range.max}`, color: theme.warning, icon: null }
            : record === index
              ? { text: 'record', color: theme.ringCloser, icon: 'trophy.fill' as const }
              : row.warmUp
                ? { text: 'riscaldamento', color: theme.textTertiary, icon: null }
                : null;
        const tone = row.warmUp ? 'textSecondary' : 'text';
        return (
          <View key={index} style={[styles.row, styles.line, { borderTopColor: theme.separator }]}>
            <View style={styles.set}>
              {row.warmUp ? (
                <Icon name="flame.fill" size={13} tone="warning" />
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
              {note?.icon ? <Icon name={note.icon} size={11} color={note.color} /> : null}
              {note ? (
                <AppText variant="footnote" weight={row.warmUp ? undefined : '600'} numeric numberOfLines={1} style={{ color: note.color }}>
                  {note.text}
                </AppText>
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  line: { minHeight: 38, borderTopWidth: StyleSheet.hairlineWidth },
  set: { width: 40 },
  value: { width: 56, textAlign: 'center' },
  note: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4 },
});
