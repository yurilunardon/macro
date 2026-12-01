import { useLocalSearchParams } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { Radius, Spacing } from '@/constants/theme';
import { getDayPlan } from '@/db/days';
import { getEntriesForDate } from '@/db/entries';
import { useLiveQuery } from '@/db/live';
import { useActivityColors } from '@/hooks/use-activity-colors';
import { useTheme } from '@/hooks/use-theme';
import { formatLongDate, isDateKey, todayKey } from '@/lib/dates';
import { formatKcal } from '@/lib/format';

/**
 * "Calorie di oggi" (round 23, board 2): how much the day lets eat and where it comes from. The
 * quiet-day base, each movement with its number and how it was counted (the Watch's, or an
 * estimate from the Calendar), then the sum done in plain sight: can eat, eaten, left.
 */
export default function DayCaloriesSheet() {
  const theme = useTheme();
  const colors = useActivityColors();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ date?: string }>();
  const date = isDateKey(params.date) ? params.date : todayKey();
  const { data } = useLiveQuery(`day-calories:${date}`, async (database) => {
    const [entries, plan] = await Promise.all([getEntriesForDate(database, date), getDayPlan(database, date)]);
    return { eaten: Math.round(entries.reduce((sum, e) => sum + e.totals.kcal, 0)), plan };
  }, ['food', 'settings', 'calendar', 'training', 'body']);

  if (!data) return <View style={[styles.flex, { backgroundColor: theme.card }]} />;
  const { plan, eaten } = data;
  const items = plan.movement?.items ?? [];
  const moved = plan.movement?.total ?? 0;
  const target = plan.targets.kcal;
  const base = target - moved;
  const left = target - eaten;

  return (
    <ScrollView style={{ backgroundColor: theme.card }} contentContainerStyle={[styles.sheet, { paddingBottom: insets.bottom + Spacing.lg }]}>
      <View>
        <AppText variant="title2" weight="800">
          Calorie di oggi
        </AppText>
        <AppText variant="subhead" tone="textSecondary">
          {date === todayKey() ? 'Quanto puoi mangiare, e da dove viene' : formatLongDate(date)}
        </AppText>
      </View>

      <View>
        <Line title="Base" detail="Il giorno tranquillo, dai tuoi Obiettivi" value={formatKcal(base)} />
        {items.map((item, i) => (
          <Line
            key={`${item.label}:${i}`}
            title={item.label}
            tag={item.estimated ? { text: 'stima', color: theme.warning, background: theme.warningSoft } : { text: 'Watch', color: colors.pink, background: `${colors.pink}33` }}
            detail={item.detail}
            value={`+${formatKcal(item.kcal)}`}
            color={colors.pink}
          />
        ))}
        {items.length === 0 ? <Line title="Movimento" detail="Niente in programma e niente dal Watch: conta solo la base" value="+0" dim /> : null}
        <Line title="Puoi mangiare" value={`${formatKcal(target)} kcal`} strong />
        <Line title="Mangiate" value={`−${formatKcal(eaten)}`} dim />
        <Line title={left >= 0 ? 'Restano' : 'Oltre'} value={`${formatKcal(Math.abs(left))} kcal`} strong color={left >= 0 ? theme.accent : theme.warning} />
      </View>

      <View style={[styles.note, { backgroundColor: theme.fill }]}>
        <AppText variant="footnote" tone="textSecondary">
          <AppText variant="footnote" weight="700">
            Perché si aggiunge?{' '}
          </AppText>
          La base è quello che consumi in un giorno senza sport. Muovendoti bruci di più: quelle calorie le puoi mangiare restando in deficit. Ne contiamo una parte (il 70%, la metà coi pesi), perché i sensori tendono a esagerare.
        </AppText>
        <AppText variant="footnote" tone="textSecondary">
          <AppText variant="footnote" weight="700">
            I dati.{' '}
          </AppText>
          Dal Watch, attraverso Apple Salute, ogni volta che apri Fuel. Senza Watch è una stima dal Calendario: ore × kcal all’ora del tipo di attività. Arrivato il dato vero, la stima sparisce.
        </AppText>
      </View>
    </ScrollView>
  );
}

function Line({
  title,
  detail,
  value,
  tag,
  color,
  strong = false,
  dim = false,
}: {
  title: string;
  detail?: string;
  value: string;
  tag?: { text: string; color: string; background: string };
  color?: string;
  strong?: boolean;
  dim?: boolean;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.line, { borderTopColor: theme.separator }]}>
      <View style={styles.flex}>
        <View style={styles.titleRow}>
          <AppText weight={strong ? '700' : '400'}>{title}</AppText>
          {tag ? (
            <View style={[styles.tag, { backgroundColor: tag.background }]}>
              <AppText variant="caption" weight="700" style={{ color: tag.color }}>
                {tag.text}
              </AppText>
            </View>
          ) : null}
        </View>
        {detail ? (
          <AppText variant="footnote" tone="textSecondary">
            {detail}
          </AppText>
        ) : null}
      </View>
      <AppText weight={strong ? '700' : '600'} numeric tone={dim && !color ? 'textSecondary' : undefined} style={color ? { color } : undefined}>
        {value}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  sheet: { paddingHorizontal: Spacing.lg, paddingTop: Spacing.xl, gap: Spacing.lg },
  line: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingVertical: Spacing.sm + 2, borderTopWidth: StyleSheet.hairlineWidth },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  tag: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6 },
  note: { padding: Spacing.md, borderRadius: Radius.md, borderCurve: 'continuous', gap: Spacing.sm },
});
