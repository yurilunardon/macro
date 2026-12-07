import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { ActivityBadge } from '@/components/activity-badge';
import { AgendaRow } from '@/components/agenda-row';
import { AppText } from '@/components/app-text';
import { Card, ListGroup, Row, SectionFooter, SectionTitle } from '@/components/card';
import { CaloriesChart } from '@/components/charts';
import { NutritionSummary } from '@/components/nutrition-summary';
import { ProgressBar } from '@/components/progress';
import { ScreenScroll } from '@/components/screen';
import { Radius, Spacing } from '@/constants/theme';
import { useLiveQuery } from '@/db/live';
import { getWorkoutHistory } from '@/db/workouts';
import { useActivityColors } from '@/hooks/use-activity-colors';
import { useReport } from '@/hooks/use-report';
import { useTheme } from '@/hooks/use-theme';
import { useToday } from '@/hooks/use-today';
import { formatMinutes } from '@/lib/calendar';
import { formatShortDate, isDateKey } from '@/lib/dates';
import { countLabel } from '@/lib/format';
import { formatDelta, formatPeriod, isPeriod } from '@/lib/report';
import { formatEuro, percent } from '@/lib/supplements';
import { openAgendaItem } from '@/services/open-agenda-item';

const TITLES: Record<string, string> = { move: 'Movimento', gym: 'Palestra', food: 'Alimentazione', supplements: 'Integratori' };

/** Up to this many done activities listed, newest first. */
const LOG_LIMIT = 60;

/** One card of the report opened: its numbers in full for the period. */
export default function ReportTopicScreen() {
  const router = useRouter();
  const theme = useTheme();
  const colors = useActivityColors();
  const today = useToday();
  const params = useLocalSearchParams<{ topic?: string; period?: string; anchor?: string }>();
  const topic = params.topic ?? 'move';
  const period = isPeriod(params.period) ? params.period : 'month';
  const anchor = isDateKey(params.anchor) ? params.anchor : today;
  const { data: history } = useLiveQuery('report-history', (database) => getWorkoutHistory(database, 3000), ['training']);
  const r = useReport(period, anchor, today, history ?? null);
  const before = r.cmp.name;
  const countOf = (summary: typeof r.move, typeId: number | null) => summary.byType.find((t) => t.typeId === typeId)?.count ?? 0;
  const highest = Math.max(1, ...r.bars.map((b) => b.total));
  const gymName = r.gymTypeId !== null ? r.types.get(r.gymTypeId)?.name : undefined;

  return (
    <ScreenScroll>
      <Stack.Screen options={{ title: topic === 'gym' ? (gymName ?? TITLES.gym) : (TITLES[topic] ?? 'Report') }} />
      <AppText variant="subhead" tone="textSecondary">
        {`${formatPeriod(period, anchor)} · rispetto ${r.cmp.to}${r.cmp.partial ? ', agli stessi giorni' : ''}`}
      </AppText>

      {topic === 'move' ? (
        <>
          <Card style={styles.chart}>
            <View style={styles.bars}>
              {r.bars.map((b, i) => (
                <View key={i} style={styles.barColumn} accessible accessibilityLabel={`${b.label}: ${countLabel(b.total, 'attività', 'attività')}`}>
                  <AppText variant="caption" tone="textSecondary" numeric style={styles.barTotal}>
                    {b.total > 0 ? String(b.total) : ' '}
                  </AppText>
                  <View style={[styles.barTrack, { backgroundColor: theme.fill }]}>
                    <View style={[styles.barStack, { height: `${(b.total / highest) * 100}%` }]}>
                      {[...b.counts.entries()].map(([typeId, n]) => {
                        const type = r.types.get(typeId);
                        return <View key={typeId} style={{ flex: n, backgroundColor: type ? colors[type.color] : theme.accent }} />;
                      })}
                    </View>
                  </View>
                  <AppText variant="caption" tone="textSecondary" numberOfLines={1}>
                    {b.label}
                  </AppText>
                </View>
              ))}
            </View>
          </Card>
          <SectionTitle>Per tipo</SectionTitle>
          <ListGroup>
            {r.move.byType.length === 0 ? <Row title="Nessuna attività fatta" chevron={false} /> : null}
            {r.move.byType.map((t) => {
              const type = r.types.get(t.typeId);
              return (
                <Row
                  key={t.typeId}
                  icon={<ActivityBadge symbol={type?.symbol ?? 'calendar'} color={type?.color ?? 'blue'} />}
                  title={type?.name ?? 'Attività'}
                  subtitle={`${countLabel(t.count, 'volta', 'volte')} · ${formatMinutes(t.minutes)}`}
                  chevron={false}
                  detail={formatDelta(t.count, countOf(r.moveBefore, t.typeId))}
                />
              );
            })}
          </ListGroup>
          <SectionFooter>{`A destra, quante in più o in meno ${r.cmp.of}.`}</SectionFooter>
          {r.log.length > 0 ? (
            <>
              <SectionTitle>Cosa hai fatto</SectionTitle>
              <ListGroup>
                {r.log.slice(0, LOG_LIMIT).map((item) => (
                  <AgendaRow
                    key={item.key}
                    item={item}
                    types={r.types}
                    gymTypeId={r.gymTypeId}
                    dayNames={r.dayNames}
                    prefix={formatShortDate(item.kind === 'workout' ? item.workout.date : item.occurrence.date)}
                    onPress={() => openAgendaItem(router, item)}
                  />
                ))}
              </ListGroup>
              {r.log.length > LOG_LIMIT ? <SectionFooter>{`E altre ${r.log.length - LOG_LIMIT}.`}</SectionFooter> : null}
            </>
          ) : null}
        </>
      ) : null}

      {topic === 'gym' ? (
        <>
          <ListGroup style={styles.first}>
            <Row title="Allenamenti" chevron={false} detail={`${r.gym.workouts.length} (${formatDelta(r.gym.workouts.length, r.gym.before)})`} />
            <Row title="Serie allenanti" chevron={false} detail={String(r.gym.workSets)} />
            <Row title="Record" chevron={false} detail={String(r.gym.records)} />
            {r.gym.days.length > 0 ? <Row title="Giorni fatti" subtitle={r.gym.days.map(([name, n]) => `${name} ${n}`).join(' · ')} chevron={false} /> : null}
            {r.gym.usualStart ? <Row title="Inizio" chevron={false} detail={`in media alle ${r.gym.usualStart}`} /> : null}
          </ListGroup>
          {r.gym.usualStart ? (
            <SectionFooter>
              {[
                r.gym.parts.morning > 0 ? `mattina ${r.gym.parts.morning}` : null,
                r.gym.parts.afternoon > 0 ? `pomeriggio ${r.gym.parts.afternoon}` : null,
                r.gym.parts.evening > 0 ? `sera ${r.gym.parts.evening}` : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </SectionFooter>
          ) : null}
          <SectionTitle>Allenamenti</SectionTitle>
          <ListGroup>
            {r.gym.workouts.length === 0 ? <Row title="Nessun allenamento" chevron={false} /> : null}
            {r.gym.workouts.map((w) => (
              <Row
                key={w.id}
                title={w.name}
                subtitle={`${formatShortDate(w.date)} · ${countLabel(w.workSets, 'serie', 'serie')}${w.records > 0 ? ` · ${countLabel(w.records, 'record', 'record')}` : ''}`}
                onPress={() => router.push({ pathname: '/calendar/session', params: { id: w.id } })}
              />
            ))}
          </ListGroup>
        </>
      ) : null}

      {topic === 'food' ? (
        <>
          <Card style={[styles.chart, styles.food]}>
            {period !== 'year' ? <CaloriesChart days={r.food.days.map((d) => ({ date: d.date, kcal: d.kcal, target: d.targetKcal }))} /> : null}
            {r.food.summary ? (
              <NutritionSummary summary={r.food.summary} />
            ) : (
              <AppText variant="subhead" tone="textSecondary">
                Nessun pasto registrato.
              </AppText>
            )}
          </Card>
          {r.food.summary ? (
            <SectionFooter>
              {`Medie sui ${r.food.loggedDays} giorni con almeno un alimento. Calorie giuste: entro il 10% dell’obiettivo, ${r.food.onTarget} giorni (${before}: ${r.food.onTargetBefore}).${period !== 'year' ? ' Il tratteggio è l’obiettivo del giorno.' : ''}`}
            </SectionFooter>
          ) : null}
        </>
      ) : null}

      {topic === 'supplements' ? (
        <>
          <ListGroup style={styles.first}>
            {r.supplements.rows.map((row) => {
              const p = percent(row.result);
              return (
                <View key={row.supplement.id} style={styles.supplement}>
                  <View style={styles.supplementTop}>
                    <AppText style={styles.flex} numberOfLines={1}>
                      {row.supplement.name}
                    </AppText>
                    <AppText tone="textSecondary" numeric>
                      {p !== null ? `${p}%` : countLabel(row.taken, 'dose', 'dosi')}
                    </AppText>
                  </View>
                  {p !== null ? (
                    <ProgressBar value={row.result.taken} target={row.result.due} color={p >= 80 ? theme.accent : theme.warning} height={5} />
                  ) : null}
                  <AppText variant="footnote" tone="textSecondary" numeric>
                    {[p !== null ? `${row.result.taken} di ${row.result.due} dosi` : null, row.at ? `di solito alle ${row.at}` : null, row.spent > 0 ? formatEuro(row.spent) : null]
                      .filter(Boolean)
                      .join(' · ')}
                  </AppText>
                </View>
              );
            })}
            <Row title="Speso" chevron={false} detail={`${formatEuro(r.supplements.spent)} (${before}: ${formatEuro(r.supplements.spentBefore)})`} />
          </ListGroup>
          <SectionFooter>Le dosi contano dai giorni in cui erano previste, l’ora da quando le hai spuntate; la spesa dalle dosi prese, ognuna al prezzo della confezione in uso quel giorno.</SectionFooter>
        </>
      ) : null}
    </ScreenScroll>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  first: { marginTop: Spacing.lg },
  chart: { marginTop: Spacing.lg },
  food: { gap: Spacing.lg },
  bars: { flexDirection: 'row', gap: 6, height: 150, alignItems: 'flex-end' },
  barColumn: { flex: 1, alignItems: 'center', gap: 4, height: '100%' },
  barTotal: { height: 16 },
  barTrack: { flex: 1, width: '100%', maxWidth: 28, borderRadius: 6, overflow: 'hidden', justifyContent: 'flex-end' },
  barStack: { width: '100%', flexDirection: 'column-reverse' },
  supplement: { paddingHorizontal: Spacing.lg, paddingVertical: Spacing.md, gap: 6, borderRadius: Radius.lg },
  supplementTop: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
});
