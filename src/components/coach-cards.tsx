/**
 * The coach where the rest of the app is: its sentence for today in the Calendar, the week on
 * Mondays, the comment at the end of a workout, and the one question ready when the diary needs it.
 * Each opens the coach over what was on screen, already knowing what it is about.
 */
import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Icon } from '@/components/icon';
import { Radius, Spacing } from '@/constants/theme';
import { getCoachHome, getCoachWorkoutNote } from '@/db/coach';
import { getSupplementDay, undoSupplementDay } from '@/db/coach-supplements';
import { useLiveQuery } from '@/db/live';
import { useTheme } from '@/hooks/use-theme';
import { lastWeek, readyQuestion, type CoachWeek } from '@/lib/coach';
import { addDays, weekdayOf, type DateKey } from '@/lib/dates';
import type { Targets } from '@/lib/goals';
import { coachFailure, useCoachKey } from '@/services/coach';
import { ensureDaily, ensureWeek, ensureWorkoutNote } from '@/services/coach-work';

export type CoachAbout = {
  /** What it is about, said on the sheet: "Panca piana". */
  about: string;
  /** The data the model gets with the question. */
  context?: string;
  /** A question to send at once. */
  question?: string;
  /** A finished workout, whose sets go with the question. */
  workout?: number;
};

/** The coach over the current screen, already on the subject. */
export function openCoach(router: ReturnType<typeof useRouter>, about: CoachAbout): void {
  const params: Record<string, string> = { about: about.about };
  if (about.context) params.context = about.context;
  if (about.question) params.question = about.question;
  if (about.workout !== undefined) params.workout = String(about.workout);
  router.push({ pathname: '/coach-ask', params });
}

/** A line of the coach: the sparkles, what it says and what a tap does. */
function CoachLine({ text, action, busy = false, onPress }: { text: string; action?: string; busy?: boolean; onPress?: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole="button"
      accessibilityLabel={`Coach: ${text}`}
      style={({ pressed }) => [styles.line, { backgroundColor: theme.card }, pressed && { backgroundColor: theme.cardPressed }]}>
      <Icon name="sparkles" size={17} tone="accent" />
      <AppText variant="subhead" tone={busy ? 'textSecondary' : 'text'} style={styles.flex}>
        {text}
      </AppText>
      {busy ? <ActivityIndicator /> : action ? (
        <AppText variant="subhead" tone="accent">
          {action}
        </AppText>
      ) : null}
    </Pressable>
  );
}

/**
 * Above today in the Calendar: the coach's sentence for the day, once asked; on Mondays, the week
 * before in three points. Nothing is asked by itself: a tap asks.
 */
export function CoachToday({ today }: { today: DateKey }) {
  const db = useSQLiteContext();
  const router = useRouter();
  const { key } = useCoachKey();
  const { data } = useLiveQuery('coach-home', getCoachHome, ['settings']);
  const [state, setState] = useState<'idle' | 'busy' | { failure: string }>('idle');
  const weekFrom = lastWeek(today).from;
  const week = data?.weeks.find((w) => w.from === weekFrom) ?? null;
  const daily = data?.daily?.date === today ? data.daily : null;
  const monday = weekdayOf(today) === 1;

  if (!key) return <CoachLine text="Collega Gemini: il coach ti dice cosa conta oggi, quando glielo chiedi." action="Collega" onPress={() => router.push('/coach')} />;
  if (!data) return null;
  if (week && monday) return <WeekCard week={week} onPress={() => router.push({ pathname: '/coach', params: { tab: 'week' } })} />;
  if (daily) return <CoachLine text={daily.text} onPress={() => openCoach(router, { about: 'Il consiglio di oggi', context: daily.text })} />;
  // On Mondays the question is about the week gone; the other days, about today.
  const run = () => {
    setState('busy');
    (monday ? ensureWeek(db, today, true) : ensureDaily(db, today, true))
      .then(() => setState('idle'))
      .catch((e: unknown) => setState({ failure: coachFailure(e) }));
  };
  if (state === 'busy') return <CoachLine text={monday ? 'Il coach sta guardando la settimana…' : 'Il coach sta guardando la giornata…'} busy />;
  if (state !== 'idle') {
    return <CoachLine text={`Il coach non ha risposto: ${state.failure.charAt(0).toLowerCase()}${state.failure.slice(1)}.`} action="Riprova" onPress={run} />;
  }
  return <CoachLine text={monday ? 'Com’è andata la settimana scorsa?' : 'Cosa conta oggi?'} action="Chiedi al coach" onPress={run} />;
}

/**
 * Today and tomorrow in the Calendar, with doses still to take: the way to tell the coach what
 * will be eaten, so it moves that day's supplements. Once moved, it says so, with "Annulla".
 */
export function SupplementDayLine({ date, today, hasDoses }: { date: DateKey; today: DateKey; hasDoses: boolean }) {
  const db = useSQLiteContext();
  const router = useRouter();
  const { key } = useCoachKey();
  const { data } = useLiveQuery('coach-supplement-day', getSupplementDay, ['settings']);
  if (!key || data === undefined || (date !== today && date !== addDays(today, 1))) return null;
  const when = date === today ? 'di oggi' : 'di domani';
  if (data?.date === date) {
    return (
      <View style={styles.dayLine}>
        <CoachLine text={`Integratori sistemati per i pasti ${when}.`} action="Annulla" onPress={() => void undoSupplementDay(db)} />
      </View>
    );
  }
  if (!hasDoses) return null;
  return (
    <View style={styles.dayLine}>
      <CoachLine
        text="Mangi in un modo diverso dal solito? Dimmelo e sistemo gli integratori."
        action="Sistema"
        onPress={() => router.push({ pathname: '/supplement-day', params: { date } })}
      />
    </View>
  );
}

/** A week in three points, with the way to the whole analysis. */
export function WeekCard({ week, onPress }: { week: CoachWeek; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.week, { backgroundColor: theme.card }, pressed && { backgroundColor: theme.cardPressed }]}>
      <View style={styles.row}>
        <Icon name="sparkles" size={17} tone="accent" />
        <AppText variant="headline" style={styles.flex}>
          La settimana scorsa
        </AppText>
        <AppText variant="footnote" tone="textSecondary">
          {weekSpan(week)}
        </AppText>
      </View>
      {week.summary.map((point, i) => (
        <View key={i} style={styles.point}>
          <AppText variant="subhead">•</AppText>
          <AppText variant="subhead" style={styles.flex}>
            {point}
          </AppText>
        </View>
      ))}
      <AppText variant="subhead" tone="accent">
        {week.proposals.length > 0 ? `Leggi l’analisi · ${week.proposals.length === 1 ? '1 proposta' : `${week.proposals.length} proposte`}` : 'Leggi l’analisi'}
      </AppText>
    </Pressable>
  );
}

/** "16–22 nov". */
export function weekSpan(week: Pick<CoachWeek, 'from' | 'to'>): string {
  const months = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
  const [, fm, fd] = week.from.split('-').map(Number);
  const [, tm, td] = week.to.split('-').map(Number);
  return fm === tm ? `${fd}–${td} ${months[tm - 1]}` : `${fd} ${months[fm - 1]} – ${td} ${months[tm - 1]}`;
}

/**
 * Under the recap of a workout: the coach's comment, only when asked, or a question of one's own.
 * Nothing goes to the coach by itself.
 */
export function CoachWorkoutComment({ workoutId, today }: { workoutId: number; today: DateKey }) {
  const db = useSQLiteContext();
  const router = useRouter();
  const { key } = useCoachKey();
  const { data } = useLiveQuery(`coach-workout:${workoutId}`, (database) => getCoachWorkoutNote(database, workoutId), ['settings']);
  // 'tried': written, or nothing to write; any other text is what went wrong.
  const [state, setState] = useState<string>('idle');

  const write = () => {
    setState('busy');
    ensureWorkoutNote(db, today, workoutId, true)
      .then(() => setState('tried'))
      .catch((e: unknown) => setState(coachFailure(e)));
  };

  if (!key || data === undefined) return null;
  const ask = (context?: string) => openCoach(router, { about: 'Questo allenamento', workout: workoutId, context });
  if (data) {
    return (
      <View style={styles.comment}>
        <CommentCard text={data.text} onReply={() => ask(`Il tuo commento: ${data.text}`)} />
      </View>
    );
  }
  if (state === 'busy') return <View style={styles.comment}><CoachLine text="Il coach sta guardando l’allenamento…" busy /></View>;
  return (
    <View style={styles.comment}>
      {state !== 'idle' && state !== 'tried' ? (
        <AppText variant="footnote" tone="danger" style={styles.error}>
          {`Il coach non ha risposto: ${state.charAt(0).toLowerCase()}${state.slice(1)}.`}
        </AppText>
      ) : null}
      <View style={styles.asks}>
        <AskButton icon="sparkles" label="Analizza" onPress={write} />
        <AskButton icon="bubble.left" label="Chiedi al coach" onPress={() => ask()} />
      </View>
    </View>
  );
}

/** One of the two ways to the coach under a workout: half the width each. */
function AskButton({ icon, label, onPress }: { icon: 'sparkles' | 'bubble.left'; label: string; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.ask, { backgroundColor: theme.card }, pressed && { backgroundColor: theme.cardPressed }]}>
      <Icon name={icon} size={16} tone="accent" />
      <AppText variant="subhead" weight="600" tone="accent">
        {label}
      </AppText>
    </Pressable>
  );
}

function CommentCard({ text, onReply }: { text: string; onReply: () => void }) {
  const theme = useTheme();
  return (
    <View style={[styles.week, { backgroundColor: theme.card }]}>
      <View style={styles.row}>
        <Icon name="sparkles" size={17} tone="accent" />
        <AppText variant="headline" style={styles.flex}>
          Il coach
        </AppText>
      </View>
      <AppText variant="subhead">{text}</AppText>
      <Pressable onPress={onReply} accessibilityRole="button" hitSlop={8} style={styles.reply}>
        <AppText variant="subhead" tone="accent">
          Rispondi
        </AppText>
      </Pressable>
    </View>
  );
}

/** Under the rings of today, when the numbers say there is something to ask. */
export function ReadyQuestion({ eaten, target, summary }: { eaten: { kcal: number; protein: number }; target: Targets | null; summary: string }) {
  const theme = useTheme();
  const router = useRouter();
  const { key } = useCoachKey();
  const question = readyQuestion(new Date().getHours(), eaten, target);
  if (!key || !question) return null;
  return (
    <Pressable
      onPress={() => openCoach(router, { about: 'Il diario di oggi', context: summary, question })}
      accessibilityRole="button"
      style={({ pressed }) => [styles.ready, { backgroundColor: theme.accentSoft }, pressed && styles.pressed]}>
      <Icon name="sparkles" size={14} tone="accent" />
      <AppText variant="subhead" weight="600" tone="accent" numberOfLines={1} style={styles.shrink}>
        {question}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  shrink: { flexShrink: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  line: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, borderRadius: Radius.lg, borderCurve: 'continuous', paddingHorizontal: Spacing.lg, paddingVertical: Spacing.md },
  week: { gap: Spacing.sm, borderRadius: Radius.lg, borderCurve: 'continuous', padding: Spacing.lg },
  point: { flexDirection: 'row', gap: 6 },
  comment: { marginTop: Spacing.lg },
  dayLine: { marginBottom: Spacing.md },
  reply: { alignSelf: 'flex-start' },
  asks: { flexDirection: 'row', gap: Spacing.sm },
  ask: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 44, borderRadius: Radius.lg, borderCurve: 'continuous' },
  error: { marginBottom: Spacing.sm, paddingHorizontal: Spacing.xs },
  ready: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', minHeight: 36, paddingHorizontal: 12, borderRadius: 18 },
  pressed: { opacity: 0.7 },
});
