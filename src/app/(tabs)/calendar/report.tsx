import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import type { SFSymbol } from 'expo-symbols';
import { useMemo, useState, type ReactNode } from 'react';
import { FlatList, Share, StyleSheet, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

import { AppText } from '@/components/app-text';
import { DayDots, HighlightCard, Spark, TargetBars, VersusBars } from '@/components/highlights';
import { ScreenScroll } from '@/components/screen';
import { Segmented } from '@/components/segmented';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useLiveQuery } from '@/db/live';
import { getWorkoutHistory, type WorkoutSummary } from '@/db/workouts';
import { useActivityColors } from '@/hooks/use-activity-colors';
import { useReport } from '@/hooks/use-report';
import { useTheme } from '@/hooks/use-theme';
import { useToday } from '@/hooks/use-today';
import { formatMinutes } from '@/lib/calendar';
import { daysFrom, formatShortDate, isDateKey, type DateKey } from '@/lib/dates';
import { countLabel, formatKcal, formatNumber } from '@/lib/format';
import { capitalize, changeScore, versus, weightPhrase } from '@/lib/highlights';
import { formatPeriod, isPeriod, periodRange, shiftPeriod, type Period } from '@/lib/report';
import { formatEuro } from '@/lib/supplements';
import { formatChange } from '@/lib/weights';
import { haptics } from '@/services/haptics';

const PERIODS = [
  { key: 'week', label: 'Settimana' },
  { key: 'month', label: 'Mese' },
  { key: 'year', label: 'Anno' },
] as const;

/**
 * The report (round 29 F): the period as cards, as the highlights in Health. Each card says in
 * one sentence how a thing went, against the same stretch of the period before, with a small
 * drawing; the ones that changed most come first, and each opens its own page. The periods are
 * pages side by side, as in Progressi.
 */
export default function ReportScreen() {
  const today = useToday();
  const { width } = useWindowDimensions();
  const page = Math.min(width, MaxContentWidth);
  const params = useLocalSearchParams<{ period?: string; anchor?: string }>();
  const [period, setPeriod] = useState<Period>(isPeriod(params.period) ? params.period : 'month');
  const [anchor, setAnchor] = useState<DateKey>(isDateKey(params.anchor) && params.anchor <= today ? params.anchor : today);
  const anchors = useMemo(() => periodAnchors(period, today), [period, today]);
  const start = Math.max(0, anchors.findIndex((a) => periodRange(period, a).to >= anchor));
  const { data: history } = useLiveQuery('report-history', (database) => getWorkoutHistory(database, 3000), ['training']);
  const current = periodRange(period, anchor).from;

  const onSettle = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = anchors[Math.max(0, Math.min(anchors.length - 1, Math.round(e.nativeEvent.contentOffset.x / page)))];
    if (next !== undefined && periodRange(period, next).from !== current) {
      haptics.selection();
      setAnchor(next);
    }
  };

  return (
    <ScreenScroll>
      <Segmented
        options={PERIODS}
        value={period}
        onChange={(next) => {
          const range = periodRange(period, anchor);
          setAnchor(range.from <= today && today <= range.to ? today : range.from);
          setPeriod(next);
        }}
      />
      <FlatList
        key={period}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        data={anchors}
        keyExtractor={(a) => a}
        initialScrollIndex={start}
        getItemLayout={(_, index) => ({ length: page, offset: page * index, index })}
        initialNumToRender={1}
        windowSize={3}
        maxToRenderPerBatch={2}
        onMomentumScrollEnd={onSettle}
        style={[styles.pager, { width: page }]}
        renderItem={({ item }) => (
          <View style={[styles.pagerPage, { width: page }]}>
            <HighlightsPage period={period} anchor={item} today={today} history={history ?? null} active={periodRange(period, item).from === current} />
          </View>
        )}
      />
    </ScreenScroll>
  );
}

/** The periods from two years back (six for years) to the one of today, the oldest first. */
function periodAnchors(period: Period, today: DateKey): DateKey[] {
  const count = period === 'week' ? 105 : period === 'month' ? 25 : 6;
  return Array.from({ length: count }, (_, i) => shiftPeriod(period, today, i - (count - 1)));
}

type Card = { key: string; score: number; node: ReactNode };

function HighlightsPage({ period, anchor, today, history, active }: { period: Period; anchor: DateKey; today: DateKey; history: readonly WorkoutSummary[] | null; active: boolean }) {
  const router = useRouter();
  const theme = useTheme();
  const colors = useActivityColors();
  const r = useReport(period, anchor, today, history);
  const { cmp } = r;
  const isCurrent = r.range.from <= today && today <= r.range.to;
  const title = isCurrent && period === 'week' ? 'Questa settimana' : isCurrent && period === 'month' ? 'Questo mese' : formatPeriod(period, anchor);
  const subtitle = cmp.partial
    ? `${period === 'week' ? `${formatPeriod(period, anchor)} · f` : 'F'}in qui, contro gli stessi giorni ${cmp.of}`
    : `${period === 'week' && isCurrent ? `${formatPeriod(period, anchor)} · r` : 'R'}ispetto ${cmp.to}`;
  const open = (topic: string) => router.push({ pathname: '/calendar/report-topic', params: { topic, period, anchor } });
  const trend = (now: number, before: number, moreIsGood = true): 'good' | 'bad' | 'neutral' =>
    now === before ? 'neutral' : now > before === moreIsGood ? 'good' : 'bad';
  // Only the days of the period that hold something to show: up to today.
  const dates = daysFrom(r.range.from, r.range.to);

  // What each day was, in the colour of its first done activity.
  const dayColor = new Map<DateKey, string>();
  for (const item of [...r.log].reverse()) {
    const date = item.kind === 'workout' ? item.workout.date : item.occurrence.date;
    if (dayColor.has(date)) continue;
    const typeId = item.kind === 'workout' ? r.gymTypeId : item.occurrence.typeId;
    const type = typeId !== null ? r.types.get(typeId) : undefined;
    if (type) dayColor.set(date, colors[type.color]);
  }

  const cards: Card[] = [];
  const typeLine = r.move.byType.map((t) => `${r.types.get(t.typeId)?.name ?? 'Attività'} ${t.count}`).join(' · ');
  if (r.move.activeDays > 0 || r.moveBefore.activeDays > 0) {
    cards.push({
      key: 'move',
      score: changeScore(r.move.activeDays, r.moveBefore.activeDays),
      node: (
        <HighlightCard
          color={colors.red}
          symbol="figure.run"
          title="Movimento"
          sentence={`${countLabel(r.move.activeDays, 'giorno attivo', 'giorni attivi')} su ${r.elapsed}`}
          delta={capitalizeOrNull(versus(r.move.activeDays, r.moveBefore.activeDays, cmp))}
          trend={trend(r.move.activeDays, r.moveBefore.activeDays)}
          footer={[typeLine, r.move.minutes > 0 ? formatMinutes(r.move.minutes) : null].filter(Boolean).join(' · ')}
          onPress={() => open('move')}>
          {period === 'year' ? (
            <VersusBars
              rows={[
                { label: cmp.labels[0], value: r.move.activeDays, text: String(r.move.activeDays), color: colors.red },
                { label: cmp.labels[1], value: r.moveBefore.activeDays, text: String(r.moveBefore.activeDays), color: colors.red },
              ]}
            />
          ) : (
            <DayDots dates={dates} colorOf={(d) => dayColor.get(d) ?? null} today={today} />
          )}
        </HighlightCard>
      ),
    });
  }

  const gymType = r.gymTypeId !== null ? r.types.get(r.gymTypeId) : undefined;
  const gymCount = r.gym.workouts.length;
  if (gymType && (gymCount > 0 || r.gym.before > 0)) {
    const color = colors[gymType.color];
    cards.push({
      key: 'gym',
      score: changeScore(gymCount, r.gym.before) + (r.gym.records > 0 ? 0.2 : 0),
      node: (
        <HighlightCard
          color={color}
          symbol={gymType.symbol as SFSymbol}
          title={gymType.name}
          sentence={`${countLabel(gymCount, 'allenamento', 'allenamenti')}${r.gym.records > 0 ? ` e ${countLabel(r.gym.records, 'record', 'record')}` : ''}`}
          delta={capitalizeOrNull(versus(gymCount, r.gym.before, cmp))}
          trend={trend(gymCount, r.gym.before)}
          footer={r.gym.days.map(([name, n]) => `${name} ${n}`).join(' · ') || null}
          onPress={() => open('gym')}>
          <VersusBars
            rows={[
              { label: cmp.labels[0], value: gymCount, text: String(gymCount), color },
              { label: cmp.labels[1], value: r.gym.before, text: String(r.gym.before), color },
            ]}
          />
        </HighlightCard>
      ),
    });
  }

  if (r.food.loggedDays > 0) {
    const avg = r.food.summary?.average;
    cards.push({
      key: 'food',
      score: changeScore(r.food.onTarget, r.food.onTargetBefore),
      node: (
        <HighlightCard
          color={theme.accent}
          symbol="fork.knife"
          title="Alimentazione"
          sentence={`Calorie giuste ${countLabel(r.food.onTarget, 'giorno', 'giorni')} su ${r.food.loggedDays}`}
          delta={capitalizeOrNull(versus(r.food.onTarget, r.food.onTargetBefore, cmp))}
          trend={trend(r.food.onTarget, r.food.onTargetBefore)}
          footer={avg ? `In media ${formatKcal(avg.kcal)} kcal e ${formatNumber(avg.protein, 0)} g di proteine` : null}
          onPress={() => open('food')}>
          {period === 'year' ? (
            <VersusBars
              rows={[
                { label: cmp.labels[0], value: r.food.onTarget, text: String(r.food.onTarget), color: theme.accent },
                { label: cmp.labels[1], value: r.food.onTargetBefore, text: String(r.food.onTargetBefore), color: theme.accent },
              ]}
            />
          ) : (
            <TargetBars
              today={today}
              days={dates.map((date) => {
                const day = r.food.days.find((d) => d.date === date);
                return { date, kcal: day?.kcal ?? 0, target: day?.targetKcal ?? 0 };
              })}
            />
          )}
        </HighlightCard>
      ),
    });
  }

  const w = r.weight;
  if (w.last) {
    const points = [...(w.start && w.start.date < cmp.now.from ? [w.start] : []), ...w.points];
    cards.push({
      key: 'weight',
      score: w.change !== null ? Math.abs(w.change) / 2 : 0,
      node: (
        <HighlightCard
          color={colors.teal}
          symbol="scalemass.fill"
          title="Peso"
          sentence={w.change !== null ? `${weightPhrase(w.change)}: ${formatNumber(w.last.kg, 1)} kg` : `${formatNumber(w.last.kg, 1)} kg`}
          delta={w.change !== null ? `${formatChange(w.change, 'kg', (n) => formatNumber(n, 1))} da ${formatShortDate(points[0].date)}` : null}
          trend="neutral"
          footer={countLabel(w.points.length, 'pesata', 'pesate')}
          onPress={() => router.push('/calendar/weight')}>
          {points.length >= 2 ? (
            <Spark
              values={points.map((p) => p.kg)}
              color={colors.teal}
              first={`${formatShortDate(points[0].date)} · ${formatNumber(points[0].kg, 1)}`}
              last={`${formatShortDate(points[points.length - 1].date)} · ${formatNumber(points[points.length - 1].kg, 1)}`}
            />
          ) : null}
        </HighlightCard>
      ),
    });
  }

  const s = r.supplements;
  if (s.rows.length > 0) {
    const p = s.percent;
    const pb = s.percentBefore;
    cards.push({
      key: 'supplements',
      score: p !== null && pb !== null ? changeScore(p, pb) : 0,
      node: (
        <HighlightCard
          color={colors.purple}
          symbol="pills.fill"
          title="Integratori"
          sentence={p !== null ? `Hai preso il ${p}% delle dosi` : `${countLabel(s.rows.reduce((sum, x) => sum + x.taken, 0), 'dose presa', 'dosi prese')}`}
          delta={p !== null && pb !== null ? capitalizeOrNull(versus(p, pb, cmp, ' punti')?.replace(/^1 punti/, '1 punto') ?? null) : null}
          trend={p !== null && pb !== null ? trend(p, pb) : 'neutral'}
          footer={s.spent > 0 ? `Speso ${formatEuro(s.spent)}` : null}
          onPress={() => open('supplements')}>
          {p !== null && pb !== null ? (
            <VersusBars
              rows={[
                { label: cmp.labels[0], value: p, text: `${p}%`, color: colors.purple },
                { label: cmp.labels[1], value: pb, text: `${pb}%`, color: colors.purple },
              ]}
            />
          ) : null}
        </HighlightCard>
      ),
    });
  }

  cards.sort((a, b) => b.score - a.score);

  const share = () => {
    const lines = [
      `Fuel · ${formatPeriod(period, anchor)}`,
      `Giorni attivi: ${r.move.activeDays} su ${r.elapsed}`,
      ...r.move.byType.map((t) => `${r.types.get(t.typeId)?.name ?? 'Attività'}: ${t.count} (${formatMinutes(t.minutes)})`),
      ...(r.gym.records > 0 ? [`Record: ${r.gym.records}`] : []),
      ...(r.food.summary ? [`Calorie giuste: ${r.food.onTarget} giorni su ${r.food.loggedDays}`, `Calorie in media: ${formatKcal(r.food.summary.average.kcal)} kcal`] : []),
      ...(w.last ? [`Peso: ${formatNumber(w.last.kg, 1)} kg${w.change !== null ? ` (${formatChange(w.change, 'kg', (n) => formatNumber(n, 1))})` : ''}`] : []),
      ...(s.percent !== null ? [`Integratori: ${s.percent}% delle dosi`] : []),
      ...(s.spent > 0 ? [`Speso in integratori: ${formatEuro(s.spent)}`] : []),
    ];
    void Share.share({ message: lines.join('\n') });
  };

  return (
    <View style={styles.page}>
      {active ? (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button icon="square.and.arrow.up" accessibilityLabel="Condividi il report" onPress={share} />
        </Stack.Toolbar>
      ) : null}
      <View style={styles.hero}>
        <AppText variant="title" weight="800" numberOfLines={1}>
          {title}
        </AppText>
        <AppText variant="subhead" tone="textSecondary">
          {subtitle}
        </AppText>
      </View>
      {r.ready && cards.length === 0 ? (
        <AppText tone="textSecondary" style={styles.empty}>
          Niente da raccontare per questo periodo.
        </AppText>
      ) : null}
      {cards.map((c) => (
        <View key={c.key}>{c.node}</View>
      ))}
    </View>
  );
}

function capitalizeOrNull(text: string | null): string | null {
  return text ? capitalize(text) : null;
}

const styles = StyleSheet.create({
  pager: { marginHorizontal: -Spacing.lg, marginTop: Spacing.lg },
  pagerPage: { paddingHorizontal: Spacing.lg },
  page: { gap: Spacing.md },
  hero: { gap: 2, marginBottom: Spacing.xs },
  empty: { marginTop: Spacing.lg },
});
