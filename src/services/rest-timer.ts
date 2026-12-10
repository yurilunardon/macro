import * as Notifications from 'expo-notifications';
import { useSyncExternalStore } from 'react';
import { Vibration } from 'react-native';

import type { RestAlert } from '@/db/settings';

import { RestActivity } from '../../modules/rest-activity';
import { ensureNotificationPermission } from './reminders';

/** Outside the "macro-" prefix, so the reminders' rescheduling never cancels a running rest. */
/**
 * The end-of-rest notification. Not "workout-rest" any more: 1.8.21–1.8.22 take that one away two
 * seconds before the end, leaving the tap to the Live Activity's alert, which never reaches the
 * Apple Watch. A notification does: with the phone put down it taps the wrist (round 34).
 */
export const REST_NOTIFICATION_ID = 'workout-rest-end';

export type RestState = {
  endsAt: number;
  /** Seconds, for the progress bar; changes with ±15 s. */
  total: number;
  /** What the rest is for, e.g. "Panca piana · serie 2". */
  label: string;
  /** The workout's name, for the Lock Screen. */
  title: string;
};

/** A sound of silence bundled with the app (see app.json): iOS plays it as its vibration. */
const VIBRATE_SOUND = 'rest-vibrate.wav';

let state: RestState | null = null;
/** When the last rest was ended by hand: "Vai" or "Salta". */
let endedByHand: number | null = null;
let alert: RestAlert = 'vibrate';
/** Ticks and a chime in the headphones at the end of the rest. */
let cues = true;
let finishTimer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * The Apple Watch is tapped only by a notification, once each (round 34: one was not enough with
 * the phone put down): a few, a moment apart, until the next set or "Vai" takes them all away.
 */
const WATCH_TAPS = 10;
const WATCH_EVERY_MS = 1500;
const REST_IDS = Array.from({ length: WATCH_TAPS }, (_, k) => (k === 0 ? REST_NOTIFICATION_ID : `${REST_NOTIFICATION_ID}-${k}`));

async function schedule(): Promise<void> {
  // Whatever was waiting goes, and so do the ones already shown: they would pile up in the list.
  await Promise.all(
    REST_IDS.flatMap((id) => [Notifications.cancelScheduledNotificationAsync(id).catch(() => {}), Notifications.dismissNotificationAsync(id).catch(() => {})]),
  );
  if (!state || state.endsAt <= Date.now()) return;
  if (!(await ensureNotificationPermission())) return;
  const sound = alert === 'sound' ? 'default' : alert === 'vibrate' && RestActivity ? VIBRATE_SOUND : false;
  // A vibration by default: felt in the pocket with the phone locked, nobody else hears it. A build
  // without the Live Activity (before 1.8.12) has no such sound, and iOS would play its default
  // one instead: there, a vibration stays a silent banner, once.
  // With alarms allowed (1.8.23, iOS 26) the end rings as an alarm, on the Watch too, until "Vai":
  // one notification is enough, as a fallback.
  let alarms = false;
  try {
    alarms = RestActivity?.alarmsReady?.() ?? false;
  } catch {
    alarms = false;
  }
  const taps = sound && !alarms ? REST_IDS : REST_IDS.slice(0, 1);
  const ends = state.endsAt;
  const label = state.label;
  await Promise.all(
    taps.map((identifier, k) =>
      Notifications.scheduleNotificationAsync({
        identifier,
        content: { title: 'Recupero finito', body: label, sound },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(ends + k * WATCH_EVERY_MS) },
      }).catch(() => {}),
    ),
  );
}

/** How often the phone buzzes once the rest is over, and for how long at most. */
const BUZZ_EVERY = 1500;
const BUZZ_FOR = 3 * 60_000;
let buzz: ReturnType<typeof setInterval> | undefined;

/**
 * With the app open the phone really vibrates when the rest is over (the haptic taps used
 * elsewhere are too light to notice between sets), and keeps vibrating until "Vai" is pressed or
 * the next set is ticked; with it locked the notification takes over.
 */
function armFinish(): void {
  clearTimeout(finishTimer);
  clearInterval(buzz);
  Vibration.cancel();
  // From 1.8.21 the app does it all natively, awake with the phone locked too.
  if (RestActivity?.arm && RestActivity.disarm) {
    try {
      if (state) RestActivity.arm(state.endsAt, cues, alert, state.label);
      else RestActivity.disarm();
      return;
    } catch {
      // Fall back to the vibration below.
    }
  }
  if (!state) return;
  const ending = state;
  finishTimer = setTimeout(() => {
    if (state !== ending) return;
    Vibration.vibrate();
    const until = Date.now() + BUZZ_FOR;
    buzz = setInterval(() => {
      if (state !== ending || Date.now() > until) {
        clearInterval(buzz);
        return;
      }
      Vibration.vibrate();
    }, BUZZ_EVERY);
  }, Math.max(0, ending.endsAt - Date.now()));
}

/**
 * The rest on the Lock Screen and in the Dynamic Island: its countdown and bar run there by
 * themselves; once over it says so until the next set, when it goes.
 */
function showActivity(): void {
  if (!RestActivity) return;
  try {
    if (state) RestActivity.show(state.title, state.label, state.endsAt - state.total * 1000, state.endsAt);
    else RestActivity.hide();
  } catch {
    // Live Activities turned off for the app: the notification is still there.
  }
}

// The rest lives in memory: one left on the Lock Screen by an app closed since has nothing behind it.
try {
  RestActivity?.hide();
} catch {
  // Nothing to end.
}

function set(next: RestState | null): void {
  state = next;
  emit();
  armFinish();
  showActivity();
  void schedule();
}

/**
 * The rest between sets: starts by itself when a set is ticked, survives leaving the app (its
 * end is a timestamp plus a scheduled notification) and can be stretched or skipped.
 */
export const restTimer = {
  start(seconds: number, label: string, options: { alert: RestAlert; cues: boolean; title: string }): void {
    alert = options.alert;
    cues = options.cues;
    endedByHand = null;
    set({ endsAt: Date.now() + seconds * 1000, total: seconds, label, title: options.title });
  },
  /**
   * Adds or takes away time. The bar keeps the length of the whole rest, so taking 15 s away
   * shortens it; adding past the full length makes the full length longer. The rest never goes
   * below zero: with less left than the change, "−15" is not offered (skipping ends it).
   */
  adjust(deltaSeconds: number): void {
    if (!state) return;
    const now = Date.now();
    const left = state.endsAt - now + deltaSeconds * 1000;
    if (left <= 0) return;
    set({ ...state, endsAt: now + left, total: Math.max(state.total, left / 1000) });
  },
  /** Ends the rest: skipped while it runs, or "Vai" once it is over. */
  stop(): void {
    if (!state) return;
    endedByHand ??= Date.now();
    set(null);
  },
  /** "Salta" is pressed: the rest is over from now, though its panel takes a moment to go. */
  markEnded(): void {
    endedByHand ??= Date.now();
  },
  /**
   * When the last rest ended, as an ISO date: about when the next set began. Null if it is still
   * running, or there was none: a set ticked then says nothing about how long it took.
   */
  endedAt(): string | null {
    if (endedByHand !== null) return new Date(endedByHand).toISOString();
    if (state && state.endsAt <= Date.now()) return new Date(state.endsAt).toISOString();
    return null;
  },
};

// −15, +15 and "Salta" pressed on the Lock Screen: the activity has moved already; the timer here
// follows, with its alarm and the panel in the app.
try {
  RestActivity?.addListener?.('onAction', ({ action, seconds }) => {
    if (action === 'adjust' && seconds !== 0) restTimer.adjust(seconds);
    else if (action === 'skip') {
      restTimer.markEnded();
      restTimer.stop();
    }
  });
} catch {
  // A build without the buttons.
}

export function useRestTimer(): RestState | null {
  return useSyncExternalStore(subscribe, () => state);
}
