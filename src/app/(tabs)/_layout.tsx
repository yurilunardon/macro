import { useRouter } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { useEffect, useState } from 'react';
import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TabBar, TabBarInsetProvider, tabBarInset } from '@/components/tab-bar';
import { useLiveQuery } from '@/db/live';
import { getActiveWorkout } from '@/db/workouts';
import { todayKey } from '@/lib/dates';
import { mealForTime } from '@/lib/meals';
import { useWorkoutStarting } from '@/services/start-workout';

/** The two tabs in the capsule; the calendar is the third, behind the round button floating between them. */
const TABS = {
  '(diary)': { label: 'Alimentazione', icon: 'fork.knife' },
  training: { label: 'Allenamento', icon: 'dumbbell', selectedIcon: 'dumbbell.fill' },
} as const;

/** A moment after opening, the other tabs are built out of sight: built on the first tap, they held up the tab bar's movement. */
const BUILD_OTHERS_AFTER_MS = 1500;

export default function TabsLayout() {
  const [built, setBuilt] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setBuilt(true), BUILD_OTHERS_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  const insets = useSafeAreaInsets();
  // Not the ticking status: only whether there is a workout, so the tabs are not drawn every second.
  const { data: active } = useLiveQuery('active-workout', getActiveWorkout, ['training']);
  const starting = useWorkoutStarting();
  const workoutOn = Boolean(active) && !starting;
  const { width: screen } = useWindowDimensions();
  const router = useRouter();
  // Alimentazione held: the scanner, for today's meal at this hour, the quickest way to log a food.
  const hold = (name: string) => {
    if (name === '(diary)') router.push({ pathname: '/add/scan', params: { meal: mealForTime(), date: todayKey() } });
  };
  return (
    <TabBarInsetProvider value={tabBarInset(insets.bottom, workoutOn)}>
      <Tabs
        screenOptions={{ headerShown: false }}
        tabBar={(props) => <TabBar {...props} screen={screen} safeBottom={insets.bottom} left="(diary)" right="training" center="calendar" tabs={TABS} onHold={hold} />}>
        <Tabs.Screen name="(diary)" options={{ title: 'Alimentazione', lazy: !built }} />
        <Tabs.Screen name="calendar" options={{ title: 'Calendario', lazy: !built }} />
        <Tabs.Screen name="training" options={{ title: 'Allenamento', lazy: !built }} />
      </Tabs>
    </TabBarInsetProvider>
  );
}
