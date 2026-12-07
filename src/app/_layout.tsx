import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { SQLiteProvider, type SQLiteDatabase } from 'expo-sqlite';
import { Suspense } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { CloudSync } from '@/components/cloud-sync';
import { FeedSync } from '@/components/feed-sync';
import { HealthSync } from '@/components/health-sync';
import { NotificationSync } from '@/components/notification-sync';
import { ToastHost } from '@/components/toast';
import { UpdateCheck } from '@/components/update-check';
import { TAB_STACK_OPTIONS } from '@/constants/navigation';
import { seedFeed } from '@/db/feed';
import { giveSupplementsTheirTimes, seedStartingPlan } from '@/db/plan';
import { DATABASE_NAME, migrateDatabase } from '@/db/schema';
import { startOverOnce } from '@/services/start-over';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';
import { todayKey } from '@/lib/dates';

/** The muscle's sheet over the program's validity: half the screen, the list still in sight above. */
const MUSCLE_SHEET = 0.56;

export { ErrorBoundary } from 'expo-router';

export const unstable_settings = { anchor: '(tabs)' };

/** Brings the database up to date, then puts the agreed plan in the calendar the first time. */
async function openDatabase(db: SQLiteDatabase): Promise<void> {
  await migrateDatabase(db);
  await startOverOnce(db);
  await giveSupplementsTheirTimes(db);
  await seedStartingPlan(db, todayKey());
  await seedFeed(db);
}

function Loading() {
  const theme = useTheme();
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.background }}>
      <ActivityIndicator />
    </View>
  );
}

export default function RootLayout() {
  const scheme = useColorScheme();
  const theme = useTheme();
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  const navigationTheme = {
    ...base,
    colors: { ...base.colors, primary: theme.accent, background: theme.background, card: theme.card, text: theme.text },
  };

  return (
    <GestureHandlerRootView style={styles.root}>
      <ThemeProvider value={navigationTheme}>
        <Suspense fallback={<Loading />}>
          <SQLiteProvider databaseName={DATABASE_NAME} onInit={openDatabase} useSuspense>
            <Stack screenOptions={{ headerBackButtonDisplayMode: 'minimal' }}>
              <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
              <Stack.Screen name="add" options={{ presentation: 'modal', headerShown: false }} />
              {/*
                An opaque bar: the time and name in it are a custom title, which iOS does not set
                apart from the sets scrolling under a transparent bar.
              */}
              <Stack.Screen
                name="workout"
                options={{
                  ...TAB_STACK_OPTIONS,
                  headerTransparent: false,
                  headerBlurEffect: undefined,
                  headerStyle: { backgroundColor: theme.background },
                  presentation: 'modal',
                  title: 'Allenamento',
                }}
              />
              <Stack.Screen name="workout-summary" options={{ presentation: 'fullScreenModal', headerShown: false }} />
              <Stack.Screen
                name="exercise-picker"
                options={{ ...TAB_STACK_OPTIONS, presentation: 'modal', title: 'Esercizi' }}
              />
              <Stack.Screen name="exercise-info" options={{ ...TAB_STACK_OPTIONS, presentation: 'modal', title: 'Esercizio' }} />
              <Stack.Screen name="activity" options={{ presentation: 'modal', headerShown: false }} />
              <Stack.Screen name="activity-type" options={{ ...TAB_STACK_OPTIONS, presentation: 'modal', title: 'Tipo di attività' }} />
              <Stack.Screen name="supplement" options={{ ...TAB_STACK_OPTIONS, presentation: 'modal', title: 'Integratore' }} />
              <Stack.Screen name="settings" options={{ presentation: 'modal', headerShown: false }} />
              <Stack.Screen
                name="coach"
                options={{
                  ...TAB_STACK_OPTIONS,
                  headerTransparent: false,
                  headerBlurEffect: undefined,
                  headerStyle: { backgroundColor: theme.background },
                  presentation: 'modal',
                  title: 'Gemini',
                }}
              />
              <Stack.Screen
                name="coach-ask"
                // A whole page, as the coach's own chat: in a sheet at half height the messages were
                // drawn over its title once the keyboard or an answer came.
                options={{ presentation: 'modal', headerShown: false }}
              />
              <Stack.Screen
                name="exercise-new"
                options={{ presentation: 'formSheet', sheetAllowedDetents: [0.75, 1], sheetGrabberVisible: true, headerShown: false }}
              />
              <Stack.Screen
                name="plan-exercise"
                options={{ presentation: 'formSheet', sheetAllowedDetents: [0.75, 1], sheetGrabberVisible: true, headerShown: false }}
              />
              <Stack.Screen
                name="nutrients"
                options={{
                  presentation: 'formSheet',
                  sheetAllowedDetents: [0.7, 1],
                  sheetGrabberVisible: true,
                  headerShown: false,
                }}
              />
              <Stack.Screen
                name="workout-done"
                options={{
                  presentation: 'formSheet',
                  sheetAllowedDetents: [0.4],
                  sheetGrabberVisible: true,
                  headerShown: false,
                }}
              />
              <Stack.Screen
                name="supplement-day"
                options={{ presentation: 'formSheet', sheetAllowedDetents: [0.75, 1], sheetGrabberVisible: true, headerShown: false }}
              />
              <Stack.Screen
                name="day-calories"
                options={{ presentation: 'formSheet', sheetAllowedDetents: [0.7, 1], sheetGrabberVisible: true, headerShown: false }}
              />
              <Stack.Screen
                name="day-workouts"
                options={{ presentation: 'formSheet', sheetAllowedDetents: [0.42, 1], sheetGrabberVisible: true, headerShown: false }}
              />
              <Stack.Screen
                name="note-sheet"
                options={{
                  presentation: 'formSheet',
                  // Half the screen and no more: it opens without the keyboard, which would lift it.
                  sheetAllowedDetents: [0.5],
                  headerShown: false,
                }}
              />
              <Stack.Screen
                name="calendar-new"
                options={{ presentation: 'formSheet', sheetAllowedDetents: [0.62, 1], sheetGrabberVisible: true, headerShown: false }}
              />
              <Stack.Screen
                name="calendar-item"
                options={{ presentation: 'formSheet', sheetAllowedDetents: [0.55, 1], sheetGrabberVisible: true, headerShown: false }}
              />
              <Stack.Screen
                name="move-workout"
                options={{ presentation: 'formSheet', sheetAllowedDetents: [0.75, 1], sheetGrabberVisible: true, headerShown: false }}
              />
              <Stack.Screen
                name="link-program"
                options={{ presentation: 'formSheet', sheetAllowedDetents: [0.6, 1], sheetGrabberVisible: true, headerShown: false }}
              />
              <Stack.Screen
                name="muscle-check"
                options={{ presentation: 'formSheet', sheetAllowedDetents: [MUSCLE_SHEET, 1], sheetGrabberVisible: true, headerShown: false }}
              />
              <Stack.Screen
                name="limits"
                options={{
                  presentation: 'formSheet',
                  sheetAllowedDetents: [0.75, 1],
                  sheetGrabberVisible: true,
                  headerShown: false,
                }}
              />
              <Stack.Screen
                name="entry/[id]"
                options={{
                  presentation: 'formSheet',
                  sheetAllowedDetents: [0.75, 1],
                  sheetGrabberVisible: true,
                  headerShown: false,
                }}
              />
            </Stack>
            <NotificationSync />
            <FeedSync />
            <HealthSync />
            <CloudSync />
            <UpdateCheck />
            <ToastHost />
          </SQLiteProvider>
        </Suspense>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
