import { useSQLiteContext } from 'expo-sqlite';
import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';

import { importHealthInbox } from '@/services/health-inbox';
import { syncHealthKit } from '@/services/healthkit';

/**
 * Reads Apple Health when the app opens and comes back: directly where the signature allows it,
 * and what Shortcuts left in the inbox. Renders nothing.
 */
export function HealthSync() {
  const db = useSQLiteContext();
  useEffect(() => {
    if (Platform.OS === 'web') return;
    let running = false;
    const run = async () => {
      if (running) return;
      running = true;
      try {
        await importHealthInbox(db);
        await syncHealthKit(db);
      } finally {
        running = false;
      }
    };
    void run();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void run();
    });
    return () => subscription.remove();
  }, [db]);
  return null;
}
