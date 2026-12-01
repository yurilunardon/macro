import { Pressable, StyleSheet, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { BreakdownKey } from '@/lib/breakdown';
import { fiberTarget } from '@/lib/calories';
import type { Targets } from '@/lib/goals';
import type { Nutrients } from '@/lib/nutrition';

import { AppText } from './app-text';
import { Icon } from './icon';
import { ProgressBar, useCountedNumber } from './progress';

export const NUTRIENT_LABELS: Record<BreakdownKey, string> = {
  protein: 'Proteine',
  carbs: 'Carboidrati',
  fat: 'Grassi',
  fiber: 'Fibre',
};

const ORDER: readonly BreakdownKey[] = ['protein', 'carbs', 'fat', 'fiber'];

/** Past the goal by more than a rounding: the bar stays full and a "!" says so. */
export function isOver(value: number, target: number): boolean {
  return target > 0 && value > target * 1.05;
}

export function nutrientTarget(key: BreakdownKey, targets: Targets): number {
  return key === 'fiber' ? fiberTarget(targets.kcal) : targets[key];
}

type MacroBarsProps = {
  totals: Nutrients;
  targets: Targets;
  /** Opens the foods behind one nutrient. */
  onPress?: (key: BreakdownKey) => void;
  /** Bars that empty or fill slowly over this long, with the calorie ring. */
  slowMs?: number;
  /**
   * Under the ring instead of beside it: as tall as the bars. Beside it they fill the row's width
   * (flex 1); in a column that same flex made them zero tall on the phone.
   */
  stacked?: boolean;
};

/**
 * Protein, carbs, fat and fibre stacked beside the calorie ring, as the metrics beside the rings
 * in Fitness: name in its colour, eaten / goal, and a bar. Each opens the foods it came from.
 */
export function MacroBars({ totals, targets, onPress, slowMs, stacked = false }: MacroBarsProps) {
  const theme = useTheme();
  return (
    <View style={stacked ? styles.stacked : styles.list}>
      {ORDER.map((key) => {
        const value = totals[key] ?? 0;
        const target = nutrientTarget(key, targets);
        const over = isOver(value, target);
        return (
          <Pressable
            key={key}
            disabled={!onPress}
            onPress={() => onPress?.(key)}
            hitSlop={{ top: 4, bottom: 4 }}
            accessibilityRole="button"
            accessibilityLabel={`${NUTRIENT_LABELS[key]}: ${Math.round(value)} su ${target} grammi${over ? ', oltre l’obiettivo' : ''}`}
            accessibilityHint="Mostra da quali alimenti arrivano"
            style={({ pressed }) => [styles.item, pressed && styles.pressed]}>
            <View style={styles.top}>
              <View style={styles.name}>
                <AppText variant="footnote" weight="600" style={{ color: theme[key] }} numberOfLines={1}>
                  {NUTRIENT_LABELS[key]}
                </AppText>
                {over ? <Icon name="exclamationmark.circle.fill" size={13} tone="warning" /> : null}
              </View>
              <MacroAmount value={value} target={target} ms={slowMs} />
            </View>
            <ProgressBar value={value} target={target} color={theme[key]} height={4} slowMs={slowMs} />
          </Pressable>
        );
      })}
    </View>
  );
}

/** How much was eaten, a little bigger than its goal: it moves with the ring, its number counting along. */
function MacroAmount({ value, target, ms }: { value: number; target: number; ms?: number }) {
  const counted = useCountedNumber(value, ms);
  return (
    // Two texts side by side, each as wide as it needs: as one, with two sizes in it, its last letters
    // were cut as the number grew. The name beside it gives way instead.
    <View style={styles.amount}>
      <AppText variant="subhead" weight="600" numeric>
        {counted}
      </AppText>
      <AppText variant="footnote" tone="textSecondary" numeric>
        {` / ${target} g`}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  // Tight, beside the ring: the ring is what the eye should find first.
  list: { flex: 1, gap: Spacing.sm },
  stacked: { alignSelf: 'stretch', gap: Spacing.sm },
  item: { gap: 2 },
  pressed: { opacity: 0.6 },
  top: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
  amount: { flexDirection: 'row', alignItems: 'baseline', flexShrink: 0 },
  name: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 4 },
});
