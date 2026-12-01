import { Link, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState, useSyncExternalStore } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { FadeInDown, FadeOutDown, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { Spacing } from '@/constants/theme';
import { useExerciseNames } from '@/hooks/use-exercise-names';
import { useTheme } from '@/hooks/use-theme';
import { useWorkoutStatus, type WorkoutStatus } from '@/hooks/use-workout-status';
import { countLabel } from '@/lib/format';
import { haptics } from '@/services/haptics';
import { restTimer } from '@/services/rest-timer';
import { openActiveWorkout } from '@/services/start-workout';

import { NOTCHED_CRADLE_RADIUS, NOTCHED_SHOULDER, NOTCHED_TAB_BAR_BUTTON, NotchedPillView } from '../../modules/notched-tab-bar';

import { AppText } from './app-text';
import { Icon } from './icon';
import { project } from './motion';
import { toast } from './toast';

const BAR_IN = FadeInDown.duration(260);
const BAR_OUT = FadeOutDown.duration(180);

/** How tall the bar is, and how far it goes down past the top of the tab bar's view. */
export const WORKOUT_BAR_HEIGHT = 54;
export const WORKOUT_BAR_OVERLAP = 12;
/** How much of the bar stands above the tab bar's view: the pages leave room for it. */
export const WORKOUT_BAR_RISE = WORKOUT_BAR_HEIGHT - WORKOUT_BAR_OVERLAP;

/** Past this, down or to a side, or thrown that way, letting go puts the bar away. */
const FLING_DOWN = 28;
const FLING_SIDE = 90;
const FLING_MS = 200;
const SETTLE = { duration: 320, dampingRatio: 1 };

// The workout whose bar was put away: its time then sits in the tab bar, until the next workout.
let hiddenId: number | null = null;
const listeners = new Set<() => void>();
const setHidden = (id: number | null) => {
  hiddenId = id;
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
export function useWorkoutBarHidden(id: number | null): boolean {
  const hidden = useSyncExternalStore(subscribe, () => hiddenId);
  return id !== null && hidden === id;
}

/**
 * The outline of the bar: a capsule whose bottom edge opens in a round cradle around the calendar's
 * button, as the tab bar's top edge does (NotchedCapsule in NotchedTabBarModule.swift, upside down).
 * Drawn here where the native glass is missing.
 */
export function notchedPillPath(width: number, height: number, overlap: number): string {
  const r = NOTCHED_CRADLE_RADIUS;
  const s = NOTCHED_SHOULDER;
  const end = height / 2;
  const mid = width / 2;
  const bottom = height;
  // The cradle's centre: below the bottom edge, where the button's centre is.
  const below = NOTCHED_TAB_BAR_BUTTON / 2 - overlap;
  const cy = bottom + below;
  const reach = Math.sqrt(Math.max((r + s) ** 2 - (s + below) ** 2, 0));
  const shoulderY = bottom - s;
  // Where each shoulder meets the cradle: on the line between their centres.
  const k = s / (r + s);
  const leftTouch = { x: mid - reach + (reach) * k, y: shoulderY + (cy - shoulderY) * k };
  const rightTouch = { x: mid + reach - reach * k, y: leftTouch.y };
  return [
    `M ${end} 0`,
    `H ${width - end}`,
    `A ${end} ${end} 0 0 1 ${width - end} ${bottom}`,
    `H ${mid + reach}`,
    `A ${s} ${s} 0 0 1 ${rightTouch.x.toFixed(2)} ${rightTouch.y.toFixed(2)}`,
    `A ${r} ${r} 0 0 0 ${leftTouch.x.toFixed(2)} ${leftTouch.y.toFixed(2)}`,
    `A ${s} ${s} 0 0 1 ${mid - reach} ${bottom}`,
    `H ${end}`,
    `A ${end} ${end} 0 0 1 ${end} 0`,
    'Z',
  ].join(' ');
}

/**
 * The workout in progress on the other tabs: a bar as wide as the tab bar, just over it, whose
 * bottom edge opens around the calendar's button. A tap brings the workout back; held, a quick look
 * with a menu; pushed down or to a side it goes, and its time takes the place of Allenamento's icon.
 */
export function WorkoutPill({ bottom, width }: { bottom: number; width: number }) {
  const status = useWorkoutStatus();
  const hidden = useWorkoutBarHidden(status?.id ?? null);
  if (!status || hidden) return null;
  return <Bar key={status.id} status={status} bottom={bottom} width={width} />;
}

function Bar({ status, bottom, width }: { status: WorkoutStatus; bottom: number; width: number }) {
  const db = useSQLiteContext();
  const router = useRouter();
  const theme = useTheme();
  const { names } = useExerciseNames();
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const fade = useSharedValue(1);
  const [flung, setFlung] = useState(false);
  const id = status.id;

  const hide = () => {
    setHidden(id);
    haptics.selection();
    toast.show('Il tempo dell’allenamento è nella barra in basso', 'eye.slash', { label: 'Mostra', onPress: () => setHidden(null) });
  };
  const fling = () => setFlung(true);

  const pan = usePanGesture({
    minDistance: 8,
    onUpdate: (event) => {
      'worklet';
      x.set(event.translationX);
      // Up it only gives a little: the bar has nowhere to go there.
      y.set(event.translationY > 0 ? event.translationY : event.translationY / 4);
    },
    onDeactivate: (event) => {
      'worklet';
      const downTo = y.get() + project(event.velocityY, 0.99);
      const sideTo = x.get() + project(event.velocityX, 0.99);
      const down = !event.canceled && downTo > FLING_DOWN && Math.abs(sideTo) < downTo * 2;
      const side = !event.canceled && !down && Math.abs(sideTo) > FLING_SIDE;
      if (down || side) {
        scheduleOnRN(fling);
        if (down) y.set(withTiming(140, { duration: FLING_MS }));
        else x.set(withTiming(Math.sign(sideTo) * 500, { duration: FLING_MS }));
        fade.set(
          withTiming(0, { duration: FLING_MS }, (finished) => {
            if (finished) scheduleOnRN(hide);
          }),
        );
        return;
      }
      x.set(withSpring(0, { ...SETTLE, velocity: event.velocityX }));
      y.set(withSpring(0, { ...SETTLE, velocity: event.velocityY }));
    },
  });
  const moving = useAnimatedStyle(() => ({
    opacity: fade.get(),
    transform: [{ translateX: x.get() }, { translateY: y.get() }],
  }));

  const color = status.resting ? theme.warning : theme.accent;
  const caption = status.resting
    ? 'Recupero'
    : status.ready
      ? 'Recupero finito'
      : [`${status.done} di ${status.total}`, status.current ? names(status.current.exercise).title : null].filter(Boolean).join(' · ');

  return (
    <Animated.View
      entering={BAR_IN}
      exiting={flung ? undefined : BAR_OUT}
      pointerEvents="box-none"
      style={[styles.slot, { bottom, width, left: '50%', marginLeft: -width / 2 }]}>
      <GestureDetector gesture={pan}>
        <Animated.View style={[{ width, height: WORKOUT_BAR_HEIGHT }, moving]}>
          {NotchedPillView ? (
            <NotchedPillView overlap={WORKOUT_BAR_OVERLAP} pointerEvents="none" style={StyleSheet.absoluteFill} />
          ) : (
            <Svg width={width} height={WORKOUT_BAR_HEIGHT} style={StyleSheet.absoluteFill} pointerEvents="none">
              <Path d={notchedPillPath(width, WORKOUT_BAR_HEIGHT, WORKOUT_BAR_OVERLAP)} fill={theme.card} stroke={theme.separator} strokeWidth={StyleSheet.hairlineWidth} />
            </Svg>
          )}
          <Link href="/workout" asChild onPress={(e) => {
            e.preventDefault();
            openActiveWorkout(db, router);
          }}>
            <Link.Trigger>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${status.name}, ${status.resting ? 'recupero' : 'in corso'}, ${status.time}. Torna all’allenamento`}
                accessibilityHint="Tieni premuto per uno sguardo veloce, trascina giù per nasconderla"
                style={styles.press}>
                <View style={[styles.row, { height: WORKOUT_BAR_HEIGHT - 16 }]}>
                  <View style={styles.left}>
                    <ProgressRing done={status.done} total={status.total} color={color} track={theme.fill}>
                      <Icon name={status.resting ? 'timer' : 'dumbbell.fill'} size={13} color={color} />
                    </ProgressRing>
                    <View style={styles.text}>
                      <AppText variant="subhead" weight="600" numberOfLines={1}>
                        {status.name}
                      </AppText>
                      <AppText variant="caption" tone="textSecondary" numeric numberOfLines={1}>
                        {caption}
                      </AppText>
                    </View>
                  </View>
                  <AppText variant="headline" weight="700" numeric style={{ color }}>
                    {status.time}
                  </AppText>
                </View>
              </Pressable>
            </Link.Trigger>
            <Link.Preview style={styles.preview}>
              <QuickLook status={status} />
            </Link.Preview>
            <Link.Menu>
              <Link.MenuAction icon="arrow.up.forward" onPress={() => openActiveWorkout(db, router)}>
                Apri l’allenamento
              </Link.MenuAction>
              {status.resting ? (
                <Link.MenuAction
                  icon="forward.end"
                  onPress={() => {
                    restTimer.markEnded();
                    restTimer.stop();
                  }}>
                  Salta il recupero
                </Link.MenuAction>
              ) : null}
              <Link.MenuAction icon="chevron.down" onPress={hide}>
                Nascondi la barra
              </Link.MenuAction>
            </Link.Menu>
          </Link>
        </Animated.View>
      </GestureDetector>
    </Animated.View>
  );
}

/** The sets done as a ring around the bar's icon: no straight line along its edge. */
function ProgressRing({ done, total, color, track, children }: { done: number; total: number; color: string; track: string; children: React.ReactNode }) {
  const size = 32;
  const stroke = 3;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const part = total > 0 ? Math.min(done / total, 1) : 0;
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} style={styles.ring}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={stroke} fill="none" />
        {part > 0 ? (
          <Circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeLinecap="round" strokeDasharray={`${c * part} ${c}`} />
        ) : null}
      </Svg>
      <View style={styles.ringIcon}>{children}</View>
    </View>
  );
}

/** Held: the workout at a glance, as an iOS preview. */
function QuickLook({ status }: { status: WorkoutStatus }) {
  const theme = useTheme();
  const { names } = useExerciseNames();
  const current = status.current;
  const set = current && status.currentSet !== null ? current.sets[status.currentSet] : null;
  const load = set ? (set.weight ?? set.targetWeight) : null;
  const reps = set ? (set.reps ?? set.targetReps) : null;
  const setsDone = current ? current.sets.filter((s) => s.done).length : 0;
  return (
    <View style={[styles.look, { backgroundColor: theme.background }]}>
      <View style={styles.lookHead}>
        <AppText variant="title" weight="800" numberOfLines={1} style={styles.flex}>
          {status.name}
        </AppText>
        <AppText variant="footnote" tone="textSecondary" numeric>
          {`da ${status.minutes} min · ${status.done} di ${status.total} serie`}
        </AppText>
      </View>
      {status.resting || status.ready ? (
        <View style={styles.rest}>
          <AppText weight="800" numeric style={[styles.restTime, { color: status.resting ? theme.warning : theme.accent }]}>
            {status.time}
          </AppText>
          <View style={styles.flex}>
            <AppText variant="footnote" weight="700" style={{ color: status.resting ? theme.warning : theme.accent }}>
              {status.resting ? 'RECUPERO' : 'RECUPERO FINITO'}
            </AppText>
            {status.restLabel ? (
              <AppText variant="footnote" tone="textSecondary" numberOfLines={1}>
                {status.restLabel.replace(/^Prossima serie: |^Prossimo esercizio: /, 'Poi: ')}
              </AppText>
            ) : null}
          </View>
        </View>
      ) : (
        <AppText variant="footnote" tone="textSecondary" numeric>
          {`In corso da ${status.time}`}
        </AppText>
      )}
      {current ? (
        <View style={[styles.lookRow, { borderTopColor: theme.separator }]}>
          <View style={styles.flex}>
            <AppText numberOfLines={1}>{names(current.exercise).title}</AppText>
            <View style={styles.bars}>
              {current.sets.map((s, i) => (
                <View key={s.id} style={[styles.miniBar, { backgroundColor: s.done ? theme.accent : theme.textTertiary, opacity: s.done || i === status.currentSet ? 1 : 0.5 }]} />
              ))}
              <AppText variant="caption" tone="textSecondary" numeric>
                {`${setsDone} di ${countLabel(current.sets.length, 'serie', 'serie')}`}
              </AppText>
            </View>
          </View>
          {load !== null || reps !== null ? (
            <AppText weight="700" numeric>
              {[load !== null ? `${load.toLocaleString('it-IT')} kg` : null, reps !== null ? `${reps}` : null].filter(Boolean).join(' × ')}
            </AppText>
          ) : null}
        </View>
      ) : null}
      {status.next ? (
        <View style={[styles.lookRow, { borderTopColor: theme.separator }]}>
          <AppText tone="textSecondary">Poi</AppText>
          <AppText weight="600" numberOfLines={1} style={styles.shrink}>
            {names(status.next.exercise).title}
          </AppText>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  shrink: { flexShrink: 1, textAlign: 'right' },
  slot: { position: 'absolute' },
  press: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 10, paddingTop: 2 },
  left: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, marginRight: Spacing.sm },
  text: { flexShrink: 1, minWidth: 0 },
  ring: { position: 'absolute', transform: [{ rotate: '-90deg' }] },
  ringIcon: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  preview: { width: 340, height: 230 },
  look: { flex: 1, padding: Spacing.lg, gap: Spacing.sm },
  lookHead: { flexDirection: 'row', alignItems: 'baseline', gap: Spacing.sm },
  rest: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  restTime: { fontSize: 34, lineHeight: 40 },
  lookRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingTop: Spacing.sm, borderTopWidth: StyleSheet.hairlineWidth },
  bars: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 4 },
  miniBar: { width: 12, height: 4, borderRadius: 2 },
});
