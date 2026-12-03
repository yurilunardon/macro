import { Stack, useRouter } from 'expo-router';
import type { SFSymbol } from 'expo-symbols';
import { Pressable, StyleSheet, View } from 'react-native';

import { ActivityBadge } from '@/components/activity-badge';
import { AppText } from '@/components/app-text';
import { ListGroup, Row, SectionFooter, SectionTitle } from '@/components/card';
import { GlowCard } from '@/components/glow-card';
import { Icon } from '@/components/icon';
import { ScreenScroll } from '@/components/screen';
import { Radius, Spacing } from '@/constants/theme';
import { getCalendar } from '@/db/calendar';
import { getFeed } from '@/db/feed';
import { useLiveQuery } from '@/db/live';
import { getWeighInPlan, getWorkHours } from '@/db/plan';
import { getSetting } from '@/db/settings';
import { getSupplements } from '@/db/supplements';
import { useActivityColors } from '@/hooks/use-activity-colors';
import { useTheme } from '@/hooks/use-theme';
import { useToday } from '@/hooks/use-today';
import { formatWeekdays, MATCH_REF, planCovers, WEEKDAYS_FROM_MONDAY, weekdayShort } from '@/lib/calendar';
import { addDays, formatShortDate, weekdayOf, type DateKey } from '@/lib/dates';
import { dayActivities, supplementMoments, type PlanWeekInput } from '@/lib/plan-week';

const LETTERS = ['D', 'L', 'M', 'M', 'G', 'V', 'S'];

/**
 * The plan behind the calendar (round 27 A): the week as a picture — what each day holds, work
 * under it — then the supplements by moment of the day and the rest as tiles. A day opens its
 * agenda; every piece opens the page it is set on.
 */
export default function PlanScreen() {
  const router = useRouter();
  const theme = useTheme();
  const colors = useActivityColors();
  const today = useToday();
  const last = addDays(today, 6);
  const { data } = useLiveQuery(
    `plan:${today}`,
    async (database) => {
      const [calendar, supplements, weighIn, work, review, feed] = await Promise.all([
        getCalendar(database, today, last),
        getSupplements(database),
        getWeighInPlan(database),
        getWorkHours(database),
        getSetting(database, 'planReviewOn'),
        getFeed(database),
      ]);
      return { calendar, supplements, weighIn, work, review, feed };
    },
    ['calendar', 'settings', 'training'],
  );

  // The coming week, Monday first: each weekday is its next date from today.
  const dateOf = (weekday: number): DateKey => addDays(today, (weekday - weekdayOf(today) + 7) % 7);
  const input: PlanWeekInput | null = data
    ? {
        types: data.calendar.types,
        plans: data.calendar.plans,
        records: data.calendar.records,
        dayNames: data.calendar.dayNames,
        weighIn: data.weighIn,
        work: data.work,
        supplements: data.supplements,
      }
    : null;
  const typeName = (typeId: number) => data?.calendar.types.find((t) => t.id === typeId)?.name;
  const openDay = (weekday: number) => router.push({ pathname: '/calendar/plan-day', params: { weekday: String(weekday) } });

  const weighIn = data?.weighIn;
  const work = data?.work;
  const moments = data ? supplementMoments(data.supplements) : [];
  const typeDays = (typeId: number) =>
    WEEKDAYS_FROM_MONDAY.filter((weekday) => (data?.calendar.plans ?? []).some((p) => p.typeId === typeId && planCovers(p, dateOf(weekday))));

  return (
    <ScreenScroll>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Menu icon="plus" accessibilityLabel="Aggiungi">
          <Stack.Toolbar.MenuAction icon="figure.run" onPress={() => router.push('/activity-type')}>
            Attività
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction icon="pills.fill" onPress={() => router.push('/supplement')}>
            Integratore
          </Stack.Toolbar.MenuAction>
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>

      <GlowCard color={theme.accent} style={styles.weekCard}>
        <AppText variant="headline">La tua settimana</AppText>
        <View style={styles.week}>
          {WEEKDAYS_FROM_MONDAY.map((weekday) => {
            const date = dateOf(weekday);
            const items = input ? dayActivities(input, date) : [];
            const working = work?.enabled && work.weekdays.includes(weekday);
            return (
              <Pressable
                key={weekday}
                onPress={() => openDay(weekday)}
                accessibilityRole="button"
                accessibilityLabel={`${weekdayShort(weekday)}: ${items.map((i) => i.label).join(', ') || 'riposo'}`}
                style={({ pressed }) => [styles.day, pressed && styles.pressed]}>
                <AppText variant="caption" weight="700" tone={date === today ? 'accent' : 'textSecondary'}>
                  {LETTERS[weekday]}
                </AppText>
                <View style={[styles.workBar, working ? { backgroundColor: colors.blue } : null]} />
                {items.length === 0 ? (
                  <AppText variant="caption" tone="textTertiary" style={[styles.tiny, styles.rest]}>
                    riposo
                  </AppText>
                ) : (
                  items.map((item) => (
                    <View key={item.key} style={[styles.block, { backgroundColor: `${colors[item.color]}2E` }]}>
                      <Icon name={item.symbol as SFSymbol} size={14} color={colors[item.color]} />
                      {/* Only a name of its own ("Push"): the kind is already the icon and the colour. */}
                      {item.label !== typeName(item.typeId) && !item.single ? (
                        <AppText variant="caption" weight="700" numberOfLines={1} style={[styles.tiny, { color: colors[item.color] }]}>
                          {item.label}
                        </AppText>
                      ) : null}
                      {item.time ? (
                        <AppText variant="caption" tone="textSecondary" numeric numberOfLines={1} style={styles.tiny}>
                          {item.time}
                        </AppText>
                      ) : null}
                    </View>
                  ))
                )}
              </Pressable>
            );
          })}
        </View>
        {work?.enabled ? (
          <View style={styles.legend}>
            <View style={[styles.legendBar, { backgroundColor: colors.blue }]} />
            <AppText variant="caption" tone="textSecondary" numeric>
              {`lavoro ${work.from}–${work.to}`}
            </AppText>
          </View>
        ) : null}
      </GlowCard>

      <Pressable
        onPress={() => router.push('/calendar/supplements')}
        accessibilityRole="button"
        style={({ pressed }) => [styles.card, { backgroundColor: pressed ? theme.cardPressed : theme.card }]}>
        <TileHead symbol="pills.fill" color={colors.purple} title="Integratori" detail={data ? String(data.supplements.length) : ''} />
        {moments.map((m) => (
          <View key={m.moment} style={[styles.moment, { borderTopColor: theme.separator }]}>
            <AppText variant="subhead" tone="textSecondary" style={styles.momentName}>
              {m.moment}
            </AppText>
            <AppText variant="subhead" style={styles.flex}>
              {m.names.join(', ')}
            </AppText>
          </View>
        ))}
      </Pressable>

      <View style={styles.tiles}>
        <Tile
          symbol="scalemass.fill"
          color={colors.teal}
          title="Pesata"
          detail={weighIn ? (weighIn.enabled ? `${weighIn.schedule === 'daily' ? 'Ogni giorno' : formatWeekdays(weighIn.weekdays)} ${weighIn.time}` : 'Spenta') : ''}
          onPress={() => router.push('/calendar/weigh-in')}
        />
        <Tile
          symbol="briefcase.fill"
          color={theme.textSecondary}
          title="Lavoro"
          detail={work ? (work.enabled ? `${workDays(work.weekdays)} ${work.from}–${work.to}` : 'Spento') : ''}
          onPress={() => router.push('/calendar/work')}
        />
        <Tile symbol="bell.fill" color={colors.red} title="Promemoria" detail="Notifiche" onPress={() => router.push('/settings/reminders')} />
      </View>

      <SectionTitle>Attività</SectionTitle>
      <ListGroup>
        {(data?.calendar.types ?? [])
          .filter((t) => !t.archived)
          .map((t) => {
            const icon = <ActivityBadge symbol={t.symbol} color={t.color} size={28} />;
            if (t.ref === MATCH_REF && data?.feed) return <Row key={t.id} icon={icon} title={t.name} detail="Dalla squadra" onPress={() => router.push('/calendar/feed')} />;
            const on = typeDays(t.id);
            return (
              <Row
                key={t.id}
                icon={icon}
                title={t.name}
                detail={on.length > 0 ? on.map((d) => weekdayShort(d)).join(', ') : 'Quando capita'}
                onPress={() => router.push({ pathname: '/calendar/activity-week', params: { type: t.id } })}
              />
            );
          })}
      </ListGroup>
      {data?.review ? (
        <SectionFooter>{data.review <= today ? 'È ora di rivedere il piano.' : `Il ${formatShortDate(data.review)} ti chiedo di rivederlo.`}</SectionFooter>
      ) : null}
    </ScreenScroll>
  );
}

/** "Lun–Ven" for the usual working week, the days otherwise. */
function workDays(weekdays: readonly number[]): string {
  const sorted = [...weekdays].sort().join(',');
  return sorted === '1,2,3,4,5' ? 'Lun–Ven' : formatWeekdays(weekdays);
}

function TileHead({ symbol, color, title, detail }: { symbol: SFSymbol; color: string; title: string; detail?: string }) {
  return (
    <View style={styles.tileHead}>
      <View style={[styles.tileIcon, { backgroundColor: color }]}>
        <Icon name={symbol} size={15} color="#FFFFFF" />
      </View>
      <AppText variant="headline" style={styles.flex}>
        {title}
      </AppText>
      {detail ? (
        <AppText variant="subhead" tone="textSecondary" numeric>
          {detail}
        </AppText>
      ) : null}
      <Icon name="chevron.right" size={13} tone="textTertiary" />
    </View>
  );
}

function Tile({ symbol, color, title, detail, onPress }: { symbol: SFSymbol; color: string; title: string; detail: string; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}: ${detail}`}
      style={({ pressed }) => [styles.tile, { backgroundColor: pressed ? theme.cardPressed : theme.card }]}>
      <View style={[styles.tileIcon, { backgroundColor: color }]}>
        <Icon name={symbol} size={15} color="#FFFFFF" />
      </View>
      <AppText variant="subhead" weight="700" numberOfLines={1} adjustsFontSizeToFit>
        {title}
      </AppText>
      <AppText variant="footnote" tone="textSecondary" numeric numberOfLines={2}>
        {detail}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.6 },
  weekCard: { padding: Spacing.lg, gap: Spacing.md },
  week: { flexDirection: 'row', gap: 4 },
  day: { flex: 1, alignItems: 'center', gap: 5, minHeight: 96 },
  workBar: { alignSelf: 'stretch', height: 4, borderRadius: 2 },
  rest: { paddingTop: Spacing.md },
  tiny: { fontSize: 10, lineHeight: 13 },
  block: { alignSelf: 'stretch', alignItems: 'center', gap: 1, paddingVertical: 6, paddingHorizontal: 2, borderRadius: 8, borderCurve: 'continuous' },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendBar: { width: 12, height: 4, borderRadius: 2 },
  card: { marginTop: Spacing.lg, padding: Spacing.lg, gap: Spacing.sm, borderRadius: Radius.lg, borderCurve: 'continuous' },
  moment: { flexDirection: 'row', gap: Spacing.md, paddingTop: Spacing.sm, borderTopWidth: StyleSheet.hairlineWidth },
  momentName: { width: 110 },
  tiles: { flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.lg },
  tile: { flex: 1, padding: Spacing.md, gap: 6, borderRadius: Radius.lg, borderCurve: 'continuous' },
  tileHead: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  tileIcon: { width: 28, height: 28, borderRadius: 8, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center' },
});
