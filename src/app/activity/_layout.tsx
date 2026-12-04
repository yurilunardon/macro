import { Stack } from 'expo-router';

import { TAB_STACK_OPTIONS } from '@/constants/navigation';

export const unstable_settings = { anchor: 'index' };

/** Nuova attività as a sheet with its own pages: the list of types comes in from the right inside it. */
export default function ActivityLayout() {
  return (
    <Stack screenOptions={TAB_STACK_OPTIONS}>
      <Stack.Screen name="index" options={{ title: 'Attività' }} />
      <Stack.Screen name="types" options={{ title: 'Tipo' }} />
      <Stack.Screen name="type" options={{ title: '' }} />
    </Stack>
  );
}
