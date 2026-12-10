import { requireOptionalNativeModule } from 'expo';

type RestActivityModule = {
  isEnabled(): boolean;
  /** Times in milliseconds since 1970. Starts the activity, or changes the one there is. */
  show(title: string, label: string, startedAt: number, endsAt: number): void;
  hide(): void;
  /**
   * The end of the rest with the phone put down (from 1.8.21): the app stays awake until then,
   * ticks and a chime in the headphones only (`sound`), quick buzzes until the next set and an
   * alert on the Lock Screen and the Apple Watch (unless `alert` is "silent"). Ms since 1970.
   */
  arm?(endsAt: number, sound: boolean, alert: 'silent' | 'vibrate' | 'sound', label: string): void;
  disarm?(): void;
  /** Alarms allowed (from 1.8.23, iOS 26): the rest's end rings as an alarm, on the Apple Watch too. */
  alarmsReady?(): boolean;
  /** A button pressed on the Lock Screen (from 1.8.15): the activity has already changed. */
  addListener?(event: 'onAction', listener: (e: { action: 'adjust' | 'skip' | ''; seconds: number }) => void): { remove(): void };
};

/**
 * The rest on the Lock Screen and in the Dynamic Island. Null where there is none: on the web,
 * and in builds made before it, which an update can still reach.
 */
export const RestActivity = requireOptionalNativeModule<RestActivityModule>('RestActivity');
