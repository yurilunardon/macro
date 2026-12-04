import { Stack, useRouter } from 'expo-router';
import { Pressable } from 'react-native';

import { ActivityBadge } from '@/components/activity-badge';
import { ListGroup, Row, SectionFooter } from '@/components/card';
import { Icon } from '@/components/icon';
import { ScreenScroll } from '@/components/screen';
import { getCalendar } from '@/db/calendar';
import { getFeed } from '@/db/feed';
import { useLiveQuery } from '@/db/live';
import { useToday } from '@/hooks/use-today';
import { MATCH_REF, planCovers, WEEKDAYS_FROM_MONDAY, weekdayShort } from '@/lib/calendar';
import { addDays, weekdayOf } from '@/lib/dates';
import { usePendingDeletes } from '@/services/undo';

/**
 * The activities of the plan (round 29 T1, as the types inside Nuova attività): a row each with
 * the days it is on; a tap opens its week, ⓘ changes the type itself.
 */
export default function ActivityTypesScreen() {
  const router = useRouter();
  const today = useToday();
  const pending = usePendingDeletes();
  const { data } = useLiveQuery(
    `activity-types-plan:${today}`,
    async (database) => {
      const [calendar, feed] = await Promise.all([getCalendar(database, today, addDays(today, 6)), getFeed(database)]);
      return { calendar, feed };
    },
    ['calendar', 'settings', 'training'],
  );
  const types = (data?.calendar.types ?? []).filter((t) => !t.archived && !pending.has(`activity-type:${t.id}`));
  const dateOf = (weekday: number) => addDays(today, (weekday - weekdayOf(today) + 7) % 7);
  const daysOf = (typeId: number) =>
    WEEKDAYS_FROM_MONDAY.filter((weekday) => (data?.calendar.plans ?? []).some((p) => p.typeId === typeId && planCovers(p, dateOf(weekday))));

  return (
    <ScreenScroll>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button icon="plus" accessibilityLabel="Nuovo tipo" onPress={() => router.push('/activity-type')} />
      </Stack.Toolbar>
      <ListGroup>
        {types.map((t) => {
          const fromTeam = t.ref === MATCH_REF && Boolean(data?.feed);
          const days = daysOf(t.id);
          return (
            <Row
              key={t.id}
              icon={<ActivityBadge symbol={t.symbol} color={t.color} size={30} />}
              title={t.name}
              subtitle={fromTeam ? 'Dalla squadra' : days.length > 0 ? days.map((d) => weekdayShort(d)).join(', ') : 'Quando capita'}
              chevron={false}
              onPress={() => (fromTeam ? router.push('/calendar/feed') : router.push({ pathname: '/calendar/activity-week', params: { type: t.id } }))}
              detail={
                <Pressable
                  onPress={() => router.push({ pathname: '/activity-type', params: { id: t.id } })}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={`Modifica ${t.name}`}>
                  <Icon name="info.circle" size={22} tone="accent" />
                </Pressable>
              }
            />
          );
        })}
      </ListGroup>
      <SectionFooter>Tocca un’attività per i suoi giorni, ⓘ per cambiarne nome, colore, icona, durata e calorie.</SectionFooter>
    </ScreenScroll>
  );
}
