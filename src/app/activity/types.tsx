import { useLocalSearchParams, useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { ActivityBadge } from '@/components/activity-badge';
import { ListGroup, Row, SectionFooter } from '@/components/card';
import { Icon } from '@/components/icon';
import { ScreenScroll } from '@/components/screen';
import { Spacing } from '@/constants/theme';
import { getActivityTypes } from '@/db/calendar';
import { useLiveQuery } from '@/db/live';
import { useTheme } from '@/hooks/use-theme';
import { typePick } from '@/hooks/type-pick';
import { formatMinutes } from '@/lib/calendar';
import { haptics } from '@/services/haptics';
import { usePendingDeletes } from '@/services/undo';

/**
 * The types of activity inside Nuova attività (round 29 T1), as the calendars in Calendar's new
 * event: a row each with its icon, length and calories, the tick on the one chosen and ⓘ to
 * change it. A tap picks and goes back; Nuovo tipo at the bottom.
 */
export default function ActivityTypesPick() {
  const router = useRouter();
  const theme = useTheme();
  const pending = usePendingDeletes();
  const { selected } = useLocalSearchParams<{ selected?: string }>();
  const { data } = useLiveQuery('activity-types', getActivityTypes, ['calendar']);
  const types = (data ?? []).filter((t) => (!t.archived || String(t.id) === selected) && !pending.has(`activity-type:${t.id}`));

  return (
    <ScreenScroll>
      <ListGroup>
        {types.map((t) => {
          const on = String(t.id) === selected;
          return (
            <Row
              key={t.id}
              icon={<ActivityBadge symbol={t.symbol} color={t.color} size={30} />}
              title={t.name}
              subtitle={[t.minutes ? formatMinutes(t.minutes) : null, t.kcalPerHour ? `${t.kcalPerHour} kcal/h` : null].filter(Boolean).join(' · ') || null}
              chevron={false}
              onPress={() => {
                haptics.selection();
                typePick.pick(t.id);
                router.back();
              }}
              detail={
                <View style={styles.end}>
                  <Pressable
                    onPress={() => router.push({ pathname: '/activity/type', params: { id: t.id } })}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={`Modifica ${t.name}`}>
                    <Icon name="info.circle" size={22} tone="accent" />
                  </Pressable>
                  <View style={styles.tick}>{on ? <Icon name="checkmark" size={16} tone="accent" weight="semibold" /> : null}</View>
                </View>
              }
            />
          );
        })}
      </ListGroup>
      <ListGroup style={styles.group}>
        <Row
          icon={
            <View style={[styles.plus, { backgroundColor: theme.fill }]}>
              <Icon name="plus" size={16} tone="accent" weight="semibold" />
            </View>
          }
          title="Nuovo tipo"
          onPress={() => router.push('/activity/type')}
        />
      </ListGroup>
      <SectionFooter>Tocca un tipo per sceglierlo, ⓘ per cambiarne nome, colore, icona, durata e calorie.</SectionFooter>
    </ScreenScroll>
  );
}

const styles = StyleSheet.create({
  end: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  tick: { width: 18, alignItems: 'center' },
  group: { marginTop: Spacing.xl },
  plus: { width: 30, height: 30, borderRadius: 8, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center' },
});
