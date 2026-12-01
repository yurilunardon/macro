/**
 * The way to the coach from the rest of the app. Nothing of it sits on the pages (the user found
 * the lines and chips in the way): menus open it, already knowing what it is about.
 */
import { useRouter } from 'expo-router';

import type { CoachWeek } from '@/lib/coach';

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

/** "16–22 nov". */
export function weekSpan(week: Pick<CoachWeek, 'from' | 'to'>): string {
  const months = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
  const [, fm, fd] = week.from.split('-').map(Number);
  const [, tm, td] = week.to.split('-').map(Number);
  return fm === tm ? `${fd}–${td} ${months[tm - 1]}` : `${fd} ${months[fm - 1]} – ${td} ${months[tm - 1]}`;
}
