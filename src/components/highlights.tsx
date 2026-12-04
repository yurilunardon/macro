import type { SFSymbol } from 'expo-symbols';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle, Polyline } from 'react-native-svg';

import { AppText } from '@/components/app-text';
import { Icon } from '@/components/icon';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { fromDateKey, type DateKey } from '@/lib/dates';

/**
 * One card of the report's highlights (round 29 F), as the ones in Health: what it is about in
 * its colour, one sentence that says it, how it went against the period before and a small
 * drawing. The whole card opens its page.
 */
export function HighlightCard({
  color,
  symbol,
  title,
  sentence,
  delta,
  trend,
  footer,
  onPress,
  children,
}: {
  color: string;
  symbol: SFSymbol;
  title: string;
  sentence: string;
  delta?: string | null;
  /** Whether the change is good news, bad news, or neither. */
  trend?: 'good' | 'bad' | 'neutral';
  footer?: ReactNode;
  onPress: () => void;
  children?: ReactNode;
}) {
  const theme = useTheme();
  const deltaColor = trend === 'good' ? theme.accent : trend === 'bad' ? theme.warning : theme.textSecondary;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[title, sentence, delta].filter(Boolean).join('. ')}
      style={({ pressed }) => [styles.card, { backgroundColor: pressed ? theme.cardPressed : theme.card }]}>
      <View style={styles.head}>
        <Icon name={symbol} size={14} color={color} />
        <AppText variant="subhead" weight="700" style={[styles.flex, { color }]}>
          {title}
        </AppText>
        <Icon name="chevron.right" size={13} tone="textTertiary" />
      </View>
      <AppText variant="title3" weight="700">
        {sentence}
      </AppText>
      {delta ? (
        <View style={styles.delta}>
          {trend && trend !== 'neutral' ? <Icon name={trend === 'good' ? 'arrow.up.right' : 'arrow.down.right'} size={12} color={deltaColor} weight="bold" /> : null}
          <AppText variant="subhead" weight="600" numeric style={{ color: deltaColor }}>
            {delta}
          </AppText>
        </View>
      ) : null}
      {children ? <View style={styles.drawing}>{children}</View> : null}
      {footer ? (
        <AppText variant="footnote" tone="textSecondary" numeric>
          {footer}
        </AppText>
      ) : null}
    </Pressable>
  );
}

/** This period and the one before as two bars, the longer one full width. */
export function VersusBars({ rows }: { rows: { label: string; value: number; text: string; color: string }[] }) {
  const theme = useTheme();
  const highest = Math.max(1e-9, ...rows.map((r) => r.value));
  return (
    <View style={styles.versus}>
      {rows.map((r, i) => (
        <View key={i} style={styles.versusRow}>
          <AppText variant="caption" tone="textSecondary" style={styles.versusLabel}>
            {r.label}
          </AppText>
          <View style={styles.flex}>
            <View style={[styles.versusBar, { width: `${Math.max(2, (r.value / highest) * 100)}%`, backgroundColor: i === 0 ? r.color : theme.fill }]} />
          </View>
          <AppText variant="subhead" weight="700" numeric style={styles.versusValue}>
            {r.text}
          </AppText>
        </View>
      ))}
    </View>
  );
}

/**
 * The days of a week or a month as dots set on their weekdays, each filled with the colour of
 * what was done that day; the days to come only outlined.
 */
export function DayDots({ dates, colorOf, today }: { dates: readonly DateKey[]; colorOf: (date: DateKey) => string | null; today: DateKey }) {
  const theme = useTheme();
  const offset = dates.length > 7 ? (fromDateKey(dates[0]).getDay() + 6) % 7 : 0;
  return (
    <View style={styles.dots}>
      {Array.from({ length: offset }, (_, i) => (
        <View key={`gap-${i}`} style={styles.dotCell} />
      ))}
      {dates.map((date) => {
        const color = colorOf(date);
        const future = date > today;
        return (
          <View key={date} style={styles.dotCell}>
            <View
              style={[
                styles.dot,
                color ? { backgroundColor: color } : future ? { borderWidth: 1, borderColor: theme.separator } : { backgroundColor: theme.fill },
              ]}>
              <AppText variant="caption" weight="700" numeric style={[styles.dotText, { color: color ? '#000000' : future ? theme.textTertiary : theme.textSecondary }]}>
                {String(fromDateKey(date).getDate())}
              </AppText>
            </View>
          </View>
        );
      })}
    </View>
  );
}

/**
 * The calories of each day against its target: a bar per day, the target as a line across, in
 * green when the day was within it and in orange when it was not.
 */
export function TargetBars({ days, today }: { days: readonly { date: DateKey; kcal: number; target: number }[]; today: DateKey }) {
  const theme = useTheme();
  const CAP = 1.4;
  return (
    <View style={styles.targetBars}>
      <View style={[styles.targetLine, { bottom: `${(1 / CAP) * 100}%`, borderColor: theme.textTertiary }]} />
      {days.map((d) => {
        const ratio = d.target > 0 && d.kcal > 0 ? Math.min(CAP, d.kcal / d.target) : 0;
        const ok = d.target > 0 && Math.abs(d.kcal - d.target) <= d.target * 0.1;
        return (
          <View key={d.date} style={styles.targetColumn}>
            <View
              style={[
                styles.targetBar,
                ratio > 0
                  ? { height: `${(ratio / CAP) * 100}%`, backgroundColor: ok ? theme.accent : theme.warning }
                  : { height: 3, backgroundColor: d.date > today ? 'transparent' : theme.fill },
              ]}
            />
          </View>
        );
      })}
    </View>
  );
}

/** A thin line through the values, a dot on the last; the first and last written below. */
export function Spark({ values, color, first, last }: { values: readonly number[]; color: string; first: string; last: string }) {
  const [width, setWidth] = useState(0);
  const HEIGHT = 44;
  const low = Math.min(...values);
  const high = Math.max(...values);
  const span = high - low || 1;
  const points = values.map((v, i) => [values.length === 1 ? width / 2 : 4 + (i / (values.length - 1)) * (width - 8), 4 + (1 - (v - low) / span) * (HEIGHT - 8)]);
  const end = points[points.length - 1];
  return (
    <View>
      <View style={{ height: HEIGHT }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        {width > 0 ? (
          <Svg width={width} height={HEIGHT}>
            <Polyline points={points.map((p) => p.join(',')).join(' ')} fill="none" stroke={color} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
            {end ? <Circle cx={end[0]} cy={end[1]} r={4} fill={color} /> : null}
          </Svg>
        ) : null}
      </View>
      <View style={styles.sparkLabels}>
        <AppText variant="caption" tone="textSecondary" numeric>
          {first}
        </AppText>
        <AppText variant="caption" tone="textSecondary" numeric>
          {last}
        </AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { padding: Spacing.lg, gap: 6, borderRadius: Radius.lg, borderCurve: 'continuous' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 2 },
  delta: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  drawing: { marginTop: Spacing.sm },
  versus: { gap: 6 },
  versusRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  versusLabel: { width: 44 },
  versusBar: { height: 14, borderRadius: 4 },
  versusValue: { minWidth: 54, textAlign: 'right' },
  dots: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 6 },
  dotCell: { width: `${100 / 7}%`, alignItems: 'center' },
  dot: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  dotText: { fontSize: 11, lineHeight: 13 },
  targetBars: { flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: 64 },
  targetLine: { position: 'absolute', left: 0, right: 0, borderTopWidth: 1, borderStyle: 'dashed' },
  targetColumn: { flex: 1, height: '100%', justifyContent: 'flex-end' },
  targetBar: { width: '100%', borderRadius: 2 },
  sparkLabels: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 },
});
