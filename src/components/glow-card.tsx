import { useId, useState, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';

import { Radius } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/**
 * The main card of a screen (round 26, rule 1): the colour of its section as a soft light from the
 * top corner, always the same, fading well before the middle. Green for food, the day's colour for
 * a workout. The colours that say how things go (red, orange, green) stay on rings and numbers.
 */
export function GlowCard({ color, strength = 1, style, children }: { color: string; strength?: number; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const theme = useTheme();
  const id = `glow-${useId().replace(/:/g, '')}`;
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  return (
    <View
      style={[styles.card, { backgroundColor: theme.card }, style]}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        if (width !== size?.width || height !== size?.height) setSize({ width, height });
      }}>
      {/* Drawn at the card's own size and corners, under what it holds. */}
      {size ? (
        <Svg width={size.width} height={size.height} style={StyleSheet.absoluteFill} pointerEvents="none">
          <Defs>
            <RadialGradient id={id} cx="0" cy="0" fx="0" fy="0" rx={size.width * 1.2} ry={size.height * 0.9} gradientUnits="userSpaceOnUse">
              <Stop offset="0" stopColor={color} stopOpacity={0.2 * strength} />
              <Stop offset="0.4" stopColor={color} stopOpacity={0.07 * strength} />
              <Stop offset="0.7" stopColor={color} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Rect width={size.width} height={size.height} rx={Radius.lg} ry={Radius.lg} fill={`url(#${id})`} />
        </Svg>
      ) : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: Radius.lg, borderCurve: 'continuous', overflow: 'hidden' },
});
