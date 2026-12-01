import { requireNativeView, requireOptionalNativeModule } from 'expo';
import type { ComponentType } from 'react';
import type { ColorValue, NativeSyntheticEvent, ViewProps } from 'react-native';

export type NotchedTabBarTab = 'left' | 'right';

export type NotchedTabBarProps = ViewProps & {
  leftLabel: string;
  leftIcon: string;
  leftSelectedIcon?: string;
  rightLabel: string;
  rightIcon: string;
  rightSelectedIcon?: string;
  /** The tab on screen: "center" is the calendar's button; "none" for none. */
  selected: NotchedTabBarTab | 'center' | 'none';
  /** Today on the calendar's button. */
  weekday: string;
  day: string;
  accent: ColorValue;
  /**
   * While a finger is down on the calendar's button. The touch is React Native's: a transparent
   * button laid over the drawn one, so the calendar can grow out of it.
   */
  calendarPressed: boolean;
  onSelect: (event: NativeSyntheticEvent<{ tab: NotchedTabBarTab }>) => void;
  /** A tab held for a moment (builds from 1.8.20): its shortcut. */
  onLongPress?: (event: NativeSyntheticEvent<{ tab: NotchedTabBarTab }>) => void;
};

/** The calendar's button: its size, centred at the top of the view (see Metrics in NotchedTabBarModule.swift). */
export const NOTCHED_TAB_BAR_BUTTON = 60;

/** How tall the view is: the button rises above the 62pt capsule by half its size less 4pt. */
export const NOTCHED_TAB_BAR_HEIGHT = 62 + NOTCHED_TAB_BAR_BUTTON / 2 - 4;

/** Null where the native code is not included: on the web, or in an app built before it. */
export const NotchedTabBarView: ComponentType<NotchedTabBarProps> | null = requireOptionalNativeModule('NotchedTabBar')
  ? requireNativeView<NotchedTabBarProps>('NotchedTabBar', 'NotchedTabBarView')
  : null;

export type NotchedPillProps = ViewProps & {
  /** How far the pill's bottom edge goes below the top of the tab bar's view. */
  overlap: number;
};

/**
 * The glass of the workout bar, with the cradle in its bottom edge. Null where the native code is
 * missing (the web, builds before 1.8.17): the bar then draws the same shape in SVG.
 */
let pill: ComponentType<NotchedPillProps> | null = null;
try {
  // A build without the view only warns when it is asked for, then fails to draw it: ask first.
  const expo = (globalThis as { expo?: { getViewConfig?: (module: string, view?: string) => unknown } }).expo;
  const present = requireOptionalNativeModule('NotchedTabBar') !== null && Boolean(expo?.getViewConfig?.('NotchedTabBar', 'NotchedPillView'));
  pill = present ? requireNativeView<NotchedPillProps>('NotchedTabBar', 'NotchedPillView') : null;
} catch {
  pill = null;
}
export const NotchedPillView = pill;

/** The cradle's radius and its rounded shoulders, as in NotchedTabBarModule.swift's Metrics. */
export const NOTCHED_CRADLE_RADIUS = NOTCHED_TAB_BAR_BUTTON / 2 + 6;
export const NOTCHED_SHOULDER = 10;
