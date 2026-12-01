import { useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Line, Path, Rect, Text as SvgText } from 'react-native-svg';

import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { daysBetween, formatShortDate, formatWeekdayInitial, type DateKey } from '@/lib/dates';
import { formatKcal, formatNumber } from '@/lib/format';

import { AppText } from './app-text';

function useWidth() {
  const [width, setWidth] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => setWidth(Math.round(e.nativeEvent.layout.width));
  return { width, onLayout };
}

type WeightPoint = { date: DateKey; kg: number };

/** Weight over time, with x proportional to the date so gaps between weigh-ins are visible. */
export function WeightChart({ points, from, to }: { points: readonly WeightPoint[]; from: DateKey; to: DateKey }) {
  const theme = useTheme();
  const { width, onLayout } = useWidth();
  const height = 180;
  const pad = { top: 12, bottom: 24, left: 36, right: 8 };

  // Measured in both cases, so the chart has its width as soon as the weigh-ins arrive: the same
  // view only changing what it holds reports no new layout.
  if (points.length === 0) {
    return (
      <View onLayout={onLayout} style={[styles.empty, { height }]}>
        <AppText tone="textSecondary" align="center">
          Nessun peso registrato in questo periodo
        </AppText>
      </View>
    );
  }

  const values = points.map((p) => p.kg);
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (max - min < 2) {
    const mid = (max + min) / 2;
    min = mid - 1;
    max = mid + 1;
  }
  const span = Math.max(1, daysBetween(from, to));
  const plotW = Math.max(0, width - pad.left - pad.right);
  const plotH = height - pad.top - pad.bottom;
  const x = (date: DateKey) => pad.left + (daysBetween(from, date) / span) * plotW;
  const y = (kg: number) => pad.top + (1 - (kg - min) / (max - min)) * plotH;
  const path = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.date).toFixed(1)},${y(p.kg).toFixed(1)}`).join(' ');
  const gridValues = [max, (max + min) / 2, min];

  return (
    <View onLayout={onLayout} style={{ height }}>
      {width > 0 ? (
        <Svg width={width} height={height}>
          {gridValues.map((v) => (
            <Line key={v} x1={pad.left} x2={width - pad.right} y1={y(v)} y2={y(v)} stroke={theme.separator} strokeWidth={1} />
          ))}
          {gridValues.map((v) => (
            <SvgText key={`l${v}`} x={pad.left - 6} y={y(v) + 4} fontSize={11} fill={theme.textSecondary} textAnchor="end">
              {formatNumber(v, 1)}
            </SvgText>
          ))}
          <SvgText x={pad.left} y={height - 6} fontSize={11} fill={theme.textSecondary}>
            {formatShortDate(from)}
          </SvgText>
          <SvgText x={width - pad.right} y={height - 6} fontSize={11} fill={theme.textSecondary} textAnchor="end">
            {formatShortDate(to)}
          </SvgText>
          <Path d={path} stroke={theme.accent} strokeWidth={2.5} fill="none" strokeLinejoin="round" strokeLinecap="round" />
          {points.length <= 40
            ? points.map((p) => (
                <Circle key={p.date} cx={x(p.date)} cy={y(p.kg)} r={3.5} fill={theme.card} stroke={theme.accent} strokeWidth={2} />
              ))
            : null}
        </Svg>
      ) : null}
    </View>
  );
}

/**
 * The weight on an exercise as steps (round 23, board 5, option C): flat while it stays, a step up
 * when it grows, each step marked with how much. x follows the date, so long pauses show.
 */
export function LoadChart({ points }: { points: readonly WeightPoint[] }) {
  const theme = useTheme();
  const { width, onLayout } = useWidth();
  const height = 190;
  const pad = { top: 22, bottom: 24, left: 34, right: 14 };
  if (points.length === 0) return <View onLayout={onLayout} style={{ height }} />;

  const from = points[0].date;
  const to = points[points.length - 1].date;
  const values = points.map((p) => p.kg);
  let min = Math.min(...values);
  let max = Math.max(...values);
  const air = Math.max(1, (max - min) * 0.12);
  min -= air;
  max += air;
  const span = Math.max(1, daysBetween(from, to));
  const plotW = Math.max(0, width - pad.left - pad.right);
  const plotH = height - pad.top - pad.bottom;
  const x = (date: DateKey) => pad.left + (daysBetween(from, date) / span) * plotW;
  const y = (kg: number) => pad.top + (1 - (kg - min) / (max - min)) * plotH;
  let line = '';
  points.forEach((p, i) => {
    line += i === 0 ? `M${x(p.date).toFixed(1)},${y(p.kg).toFixed(1)}` : `H${x(p.date).toFixed(1)}V${y(p.kg).toFixed(1)}`;
  });
  const end = `H${(pad.left + plotW).toFixed(1)}`;
  const area = `${line}${end}V${pad.top + plotH}H${x(from).toFixed(1)}Z`;
  const ups = points.flatMap((p, i) => (i > 0 && p.kg > points[i - 1].kg ? [{ ...p, by: p.kg - points[i - 1].kg }] : []));
  // A label over each step while they have room; past a dozen, only the dots.
  const labelled = ups.length <= 12;
  const grid = [...new Set([max - air, (max + min) / 2, min + air].map((v) => Math.round(v * 2) / 2))];

  return (
    <View onLayout={onLayout} style={{ height }}>
      {width > 0 ? (
        <Svg width={width} height={height}>
          {grid.map((v) => (
            <Line key={v} x1={pad.left} x2={width - pad.right} y1={y(v)} y2={y(v)} stroke={theme.separator} strokeWidth={StyleSheet.hairlineWidth} />
          ))}
          {grid.map((v) => (
            <SvgText key={`l${v}`} x={pad.left - 6} y={y(v) + 4} fontSize={11} fill={theme.textSecondary} textAnchor="end">
              {formatNumber(v, 1)}
            </SvgText>
          ))}
          <Path d={area} fill={theme.accent} opacity={0.12} />
          <Path d={line + end} stroke={theme.accent} strokeWidth={2.5} fill="none" strokeLinejoin="round" />
          {ups.map((u) => (
            <Circle key={u.date} cx={x(u.date)} cy={y(u.kg)} r={4} fill={theme.accent} />
          ))}
          {labelled
            ? ups.map((u) => (
                <SvgText key={`t${u.date}`} x={x(u.date)} y={y(u.kg) - 9} fontSize={10} fontWeight="700" fill={theme.accent} textAnchor="middle">
                  {`+${formatNumber(u.by, 2)}`}
                </SvgText>
              ))
            : null}
          <SvgText x={pad.left} y={height - 6} fontSize={11} fill={theme.textSecondary}>
            {formatShortDate(from)}
          </SvgText>
          <SvgText x={width - pad.right} y={height - 6} fontSize={11} fill={theme.textSecondary} textAnchor="end">
            {formatShortDate(to)}
          </SvgText>
        </Svg>
      ) : null}
    </View>
  );
}

type DayBar = { date: DateKey; kcal: number; target: number };

/**
 * Kcal per day as bars, with the target dashed: one line when every day has the same target,
 * a mark per day when training and rest days differ. Bars over their day's target are red.
 */
export function CaloriesChart({ days }: { days: readonly DayBar[] }) {
  const theme = useTheme();
  const { width, onLayout } = useWidth();
  const height = 160;
  const pad = { top: 16, bottom: 22 };
  const maxValue = Math.max(...days.map((d) => Math.max(d.target * 1.2, d.kcal)), 1);
  const sameTarget = days.every((d) => d.target === days[0]?.target);
  const plotH = height - pad.top - pad.bottom;
  const slot = days.length > 0 ? width / days.length : 0;
  const barW = Math.max(1.5, Math.min(28, slot * 0.6));
  const labelEvery = days.length <= 31 ? 7 : 30;
  const y = (v: number) => pad.top + (1 - v / maxValue) * plotH;

  return (
    <View
      onLayout={onLayout}
      style={{ height }}
      accessible
      accessibilityLabel={days.map((d) => `${formatShortDate(d.date)}: ${formatKcal(d.kcal)} kcal`).join(', ')}>
      {width > 0 ? (
        <Svg width={width} height={height}>
          {days.map((d, i) => {
            const top = y(d.kcal);
            const over = d.target > 0 && d.kcal > d.target * 1.05;
            return (
              <Rect
                key={d.date}
                x={i * slot + (slot - barW) / 2}
                y={top}
                width={barW}
                height={Math.max(0, pad.top + plotH - top)}
                rx={4}
                fill={d.kcal === 0 ? theme.track : over ? theme.danger : theme.accent}
              />
            );
          })}
          {sameTarget && days[0]?.target > 0 ? (
            <Line
              x1={0}
              x2={width}
              y1={y(days[0].target)}
              y2={y(days[0].target)}
              stroke={theme.textSecondary}
              strokeWidth={1}
              strokeDasharray="4 4"
            />
          ) : null}
          {!sameTarget
            ? days.map((d, i) =>
                d.target > 0 ? (
                  <Line
                    key={`t${d.date}`}
                    x1={i * slot + slot * 0.1}
                    x2={i * slot + slot * 0.9}
                    y1={y(d.target)}
                    y2={y(d.target)}
                    stroke={theme.textSecondary}
                    strokeWidth={1.5}
                    strokeDasharray="3 3"
                  />
                ) : null,
              )
            : null}
          {days.map((d, i) =>
            // A week shows every weekday; longer periods show a date every week or month.
            days.length <= 7 || (days.length - 1 - i) % labelEvery === 0 ? (
              <SvgText
                key={`d${d.date}`}
                x={i * slot + slot / 2}
                y={height - 6}
                fontSize={11}
                fill={theme.textSecondary}
                textAnchor={days.length <= 7 ? 'middle' : i === 0 ? 'start' : i === days.length - 1 ? 'end' : 'middle'}>
                {days.length <= 7 ? formatWeekdayInitial(d.date) : formatShortDate(d.date)}
              </SvgText>
            ) : null,
          )}
        </Svg>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  empty: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: Spacing.lg },
});
