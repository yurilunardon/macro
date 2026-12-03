import { describe, expect, it } from 'vitest';

import { defaultRestSeconds, exerciseNames, exerciseSearchText, loadIncrement } from '../exercises';
import {
  setRows,
  summarizeSets,
  bestOneRepMax,
  dayIcon,
  allSetsDone,
  averageSetTimes,
  compareWorkouts,
  setTimes,
  exerciseChange,
  setTrend,
  estimateOneRepMax,
  formatDuration,
  formatLifted,
  formatSet,
  formatSetShort,
  formatWorkoutLength,
  formatWorkoutLengthShort,
  muscleShare,
  nextInRotation,
  progression,
  setsPerMuscle,
  suggestNext,
  tonnage,
  workoutProgress,
  type LoggedSet,
} from '../training';

const set = (weight: number | null, reps: number | null, extra: Partial<LoggedSet> = {}): LoggedSet => ({
  type: 'normal',
  weight,
  reps,
  seconds: null,
  rir: null,
  done: true,
  ...extra,
});

const plan = { sets: 3, repMin: 8, repMax: 12 };

describe('suggestNext', () => {
  it('adds load once every set reaches the top of the range', () => {
    expect(suggestNext(plan, [set(80, 12), set(80, 12), set(80, 12)], 2.5, 'weight')).toEqual({
      kind: 'increase',
      weight: 82.5,
      reps: 8,
    });
  });

  it('otherwise keeps the weight and asks for one more rep than the weakest set', () => {
    expect(suggestNext(plan, [set(80, 10), set(80, 9), set(80, 8)], 2.5, 'weight')).toEqual({
      kind: 'repeat',
      weight: 80,
      reps: 9,
    });
  });

  it('ignores warm-ups and sets that were not done', () => {
    const last = [set(40, 10, { type: 'warmup' }), set(80, 12), set(80, 12), set(80, 12), set(90, 3, { done: false })];
    expect(suggestNext(plan, last, 2.5, 'weight')).toMatchObject({ kind: 'increase', weight: 82.5 });
  });

  it('never asks for fewer reps than the bottom of the range', () => {
    expect(suggestNext(plan, [set(100, 5), set(100, 4)], 2.5, 'weight')).toMatchObject({ kind: 'repeat', reps: 8 });
  });

  it('adds reps on bodyweight exercises and time on holds', () => {
    expect(suggestNext(plan, [set(null, 9), set(null, 8)], 2.5, 'bodyweight')).toEqual({ kind: 'repeat', weight: null, reps: 9 });
    expect(suggestNext(plan, [set(null, null, { seconds: 40 })], 2.5, 'time')).toEqual({ kind: 'hold', seconds: 45 });
    expect(suggestNext(plan, [], 2.5, 'weight')).toEqual({ kind: 'first' });
  });
});

describe('progression', () => {
  const range = { min: 8, max: 12 };

  it('goes up once every work set reaches the top of the range', () => {
    expect(progression([set(80, 12), set(80, 13), set(80, 12)], range, 'weight', 2.5)).toEqual({
      direction: 'up',
      counts: [12, 13, 12],
      weight: 82.5,
    });
  });

  it('goes down when half or more of the sets fall under the bottom', () => {
    expect(progression([set(80, 7), set(80, 6), set(80, 8)], range, 'weight', 2.5)).toMatchObject({ direction: 'down', weight: 77.5 });
  });

  it('says nothing when the sets sit inside the range, or without a range', () => {
    expect(progression([set(80, 12), set(80, 10), set(80, 7)], range, 'weight', 2.5)).toBeNull();
    expect(progression([set(80, 14)], null, 'weight', 2.5)).toBeNull();
    expect(progression([], range, 'weight', 2.5)).toBeNull();
  });

  it('ignores warm-ups, and only names a weight for loaded exercises', () => {
    expect(progression([set(40, 5, { type: 'warmup' }), set(80, 12)], range, 'weight', 2.5)).toMatchObject({ direction: 'up' });
    expect(progression([set(null, 15), set(null, 14)], range, 'bodyweight', 2.5)).toMatchObject({ direction: 'up', weight: null });
    expect(progression([set(null, null, { seconds: 70 })], { min: 30, max: 60 }, 'time', 2.5)).toMatchObject({ counts: [70] });
  });
});

describe('one-rep max', () => {
  it('uses Epley up to 12 reps', () => {
    expect(estimateOneRepMax(100, 1)).toBe(100);
    expect(estimateOneRepMax(80, 6)).toBeCloseTo(96);
    expect(estimateOneRepMax(50, 15)).toBeNull();
    expect(bestOneRepMax([set(80, 6), set(85, 3), set(60, 10, { type: 'warmup' })])).toBeCloseTo(96);
  });
});

describe('formatting', () => {
  it('writes sets the way they are said in the gym', () => {
    expect(formatSet({ weight: 80, reps: 8, seconds: null }, 'weight')).toBe('80 kg × 8');
    expect(formatSet({ weight: 22.5, reps: 10, seconds: null }, 'weight')).toBe('22,5 kg × 10');
    expect(formatSet({ weight: null, reps: 12, seconds: null }, 'bodyweight')).toBe('× 12');
    expect(formatSet({ weight: 10, reps: 6, seconds: null }, 'bodyweight')).toBe('+10 kg × 6');
    expect(formatSet({ weight: null, reps: null, seconds: 45 }, 'time')).toBe('45 s');
  });

  it('formats rests, running and finished workouts', () => {
    expect(formatDuration(90)).toBe('1:30');
    expect(formatDuration(3725)).toBe('1:02:05');
    expect(formatWorkoutLength(48 * 60)).toBe('48 min');
    expect(formatWorkoutLength(65 * 60)).toBe('1 h 05 min');
  });
});

describe('summarizeSets and setRows', () => {
  const set = (weight: number | null, reps: number | null, type: 'normal' | 'drop' | 'warmup' = 'normal', seconds: number | null = null) => ({ type, weight, reps, seconds });

  it('sums an exercise up on one line, from the lowest to the highest', () => {
    expect(summarizeSets([set(80, 8), set(80, 8), set(75, 6)], 'weight')).toEqual({ count: 3, weight: '75–80 kg', reps: '6–8 rip', time: null });
    expect(summarizeSets([set(80, 8), set(80, 8)], 'weight')).toEqual({ count: 2, weight: '80 kg', reps: '8 rip', time: null });
    expect(summarizeSets([set(0, 12), set(0, 10)], 'bodyweight').weight).toBeNull();
    expect(summarizeSets([set(null, null, 'normal', 45), set(null, null, 'normal', 90)], 'time').time).toBe('45 s–1:30');
  });

  it('numbers the sets as the workout does and says what was off the plan', () => {
    const rows = setRows([set(40, 10, 'warmup'), set(80, 8), set(80, 6), set(60, 14, 'drop'), set(80, 13)], 'weight', { min: 8, max: 12 });
    expect(rows.map((r) => r.badge)).toEqual(['R', '1', '2', 'D', '3']);
    expect(rows.map((r) => r.outside)).toEqual([null, null, 'below', null, 'above']);
    expect(rows[1]).toMatchObject({ weight: '80 kg', reps: '8 rip', warmUp: false });
  });
});

describe('volume', () => {
  it('sums kg × reps of the work sets', () => {
    expect(tonnage([set(80, 10), set(80, 8), set(40, 10, { type: 'warmup' })])).toBe(1440);
  });

  it('counts a set fully for the main muscle and half for the secondary ones', () => {
    const totals = setsPerMuscle([
      { muscle: 'chest', secondary: ['triceps', 'shoulders'], count: 3 },
      { muscle: 'triceps', secondary: [], count: 2 },
    ]);
    expect(totals.get('chest')).toBe(3);
    expect(totals.get('triceps')).toBe(3.5);
    expect(totals.get('shoulders')).toBe(1.5);
  });

  it('gives one muscle its share of an exercise', () => {
    const bench = { muscle: 'chest' as const, secondary: ['triceps' as const] };
    expect(muscleShare(bench, 'chest')).toBe(1);
    expect(muscleShare(bench, 'triceps')).toBe(0.5);
    expect(muscleShare(bench, 'back')).toBe(0);
  });
});

describe('workoutProgress', () => {
  it('counts ticked sets and volume, and points at the first set still to do', () => {
    const progress = workoutProgress([
      { sets: [set(80, 10), set(80, 8)] },
      { sets: [set(40, 12), set(40, null, { done: false }), set(40, null, { done: false })] },
      { sets: [set(20, null, { done: false })] },
    ]);
    expect(progress).toEqual({ done: 3, total: 6, volume: 1920, exercisesDone: 1, current: { exercise: 1, set: 1 } });
    expect(workoutProgress([{ sets: [set(80, 10)] }]).current).toBeNull();
  });

  it('follows the last set ticked when one is skipped, then goes back for it', () => {
    const ticked = (weight: number, doneAt: string) => ({ ...set(weight, 10), doneAt });
    const open = (weight: number) => ({ ...set(weight, null, { done: false }), doneAt: null });
    const skipped = [{ sets: [ticked(80, '1'), open(80)] }, { sets: [ticked(40, '2'), open(40)] }];
    expect(workoutProgress(skipped).current).toEqual({ exercise: 1, set: 1 });
    skipped[1].sets[1] = ticked(40, '3');
    expect(workoutProgress(skipped).current).toEqual({ exercise: 0, set: 1 });
  });
});

describe('rotation and exercises', () => {
  it('goes to the day after the last one done, and back to the first', () => {
    expect(nextInRotation(['push', 'pull', 'legs'], null)).toBe('push');
    expect(nextInRotation(['push', 'pull', 'legs'], 'pull')).toBe('legs');
    expect(nextInRotation(['push', 'pull', 'legs'], 'legs')).toBe('push');
    expect(nextInRotation([], null)).toBeNull();
  });

  it('knows sensible increments, rests and search text', () => {
    expect(loadIncrement('barbell')).toBe(2.5);
    expect(loadIncrement('dumbbell')).toBe(2);
    expect(defaultRestSeconds('chest', 'barbell')).toBe(180);
    expect(defaultRestSeconds('biceps', 'cable')).toBe(90);
    expect(exerciseSearchText('Panca piana con bilanciere', 'Bench press', 'chest', 'barbell')).toContain('bench press');
  });

  it('shows the chosen name first and the other one under it', () => {
    const bench = { name: 'Panca piana con bilanciere', nameEn: 'Bench press' };
    expect(exerciseNames(bench, 'en')).toEqual({ title: 'Bench press', subtitle: 'Panca piana con bilanciere' });
    expect(exerciseNames(bench, 'it')).toEqual({ title: 'Panca piana con bilanciere', subtitle: 'Bench press' });
    expect(exerciseNames({ name: 'Panca Technogym', nameEn: null }, 'en')).toEqual({ title: 'Panca Technogym', subtitle: null });
  });
});

describe('program templates', () => {
  it('only uses exercises that ship with the app, once per day', async () => {
    const { BUILT_IN_EXERCISES } = await import('@/data/exercises');
    const { PROGRAM_TEMPLATES } = await import('../templates');
    const refs = new Set(BUILT_IN_EXERCISES.map((e) => e.ref));
    expect(refs.size).toBe(BUILT_IN_EXERCISES.length);
    for (const template of PROGRAM_TEMPLATES) {
      for (const day of template.days) {
        const dayRefs = day.exercises.map((e) => e.ref);
        expect(new Set(dayRefs).size).toBe(dayRefs.length);
        for (const ex of day.exercises) {
          expect(refs.has(ex.ref), ex.ref).toBe(true);
          expect(ex.repMin).toBeLessThanOrEqual(ex.repMax);
        }
      }
    }
  });
});

describe('dayIcon', () => {
  it('tells push, pull, legs, upper and lower apart', () => {
    expect(dayIcon('Push')).toBe('figure.strengthtraining.traditional');
    expect(dayIcon('Pull A')).toBe('figure.rower');
    expect(dayIcon('Legs')).toBe('figure.step.training');
    expect(dayIcon('Gambe')).toBe('figure.step.training');
    expect(dayIcon('Upper 1')).toBe('figure.arms.open');
    expect(dayIcon('Lower 2')).toBe('figure.stairs');
    expect(dayIcon('Full body')).toBe('figure.cross.training');
    expect(dayIcon('Giorno 3')).toBe('figure.strengthtraining.functional');
  });
});

describe('short formats', () => {
  it('writes a set in little room', () => {
    expect(formatSetShort({ weight: 90, reps: 6, seconds: null }, 'weight')).toBe('90×6');
    expect(formatSetShort({ weight: 22.5, reps: 8, seconds: null }, 'weight')).toBe('22,5×8');
    expect(formatSetShort({ weight: null, reps: 12, seconds: null }, 'bodyweight')).toBe('×12');
    expect(formatSetShort({ weight: null, reps: null, seconds: 45 }, 'time')).toBe('45 s');
  });

  it('writes a length for a narrow column', () => {
    expect(formatWorkoutLengthShort(41 * 60)).toBe('41 min');
    expect(formatWorkoutLengthShort(62 * 60)).toBe('1 h 02');
  });

  it('writes what was lifted in kilos, then tons', () => {
    expect(formatLifted(850)).toBe('850 kg');
    expect(formatLifted(6100)).toBe('6,1 t');
  });
});

describe('compareWorkouts', () => {
  const numbers = { seconds: 3600, sets: 12, lifted: 3400 };

  it('says each number against last time', () => {
    expect(compareWorkouts(numbers, { seconds: 3900, sets: 10, lifted: 3220 })).toEqual({
      duration: '5 min in meno',
      sets: '2 in più',
      lifted: '180 kg in più',
      liftedTrend: 'up',
    });
  });

  it('goes to tons for a big change, and says when less was lifted', () => {
    expect(compareWorkouts(numbers, { ...numbers, lifted: 5000 })).toMatchObject({ lifted: '1,6 t in meno', liftedTrend: 'down' });
  });

  it('calls equal what rounds to the same', () => {
    expect(compareWorkouts(numbers, { seconds: 3610, sets: 12, lifted: 3400.2 })).toEqual({
      duration: 'come l’ultima volta',
      sets: 'come l’ultima volta',
      lifted: 'come l’ultima volta',
      liftedTrend: 'same',
    });
  });
});

describe('setTimes', () => {
  const at = (minutes: number, seconds = 0) => new Date(Date.UTC(2026, 10, 4, 18, minutes, seconds)).toISOString();

  it('averages the time from one tick to the next, whatever order the sets are in', () => {
    const sets = [
      { doneAt: at(6), startedAt: null },
      { doneAt: at(0), startedAt: null },
      { doneAt: at(2), startedAt: null },
    ];
    expect(setTimes(sets).between).toBe(180);
  });

  it('leaves out a pause and sets not ticked', () => {
    const sets = [
      { doneAt: at(0), startedAt: null },
      { doneAt: at(2), startedAt: null },
      { doneAt: null, startedAt: null },
      { doneAt: at(40), startedAt: null },
    ];
    expect(setTimes(sets).between).toBe(120);
  });

  it('times a set from the end of the rest before it, when known', () => {
    const sets = [
      { doneAt: at(2), startedAt: at(1, 30) },
      { doneAt: at(5), startedAt: at(4) },
      { doneAt: at(8), startedAt: null },
    ];
    expect(setTimes(sets).work).toBe(45);
  });

  it('has nothing to say with too little', () => {
    expect(setTimes([])).toEqual({ between: null, work: null });
    expect(setTimes([{ doneAt: at(0), startedAt: null }])).toEqual({ between: null, work: null });
  });
});

describe('averageSetTimes', () => {
  it('adds workouts up so each set counts the same', () => {
    const one = { betweenSeconds: 200, betweens: 2, workSeconds: 0, works: 0 };
    const two = { betweenSeconds: 400, betweens: 2, workSeconds: 90, works: 2 };
    expect(averageSetTimes([one, two])).toEqual({ between: 150, work: 45 });
    expect(averageSetTimes([])).toEqual({ between: null, work: null });
  });
});

describe('allSetsDone', () => {
  const set = (id: number, done: boolean) => ({ id, done });

  it('wants every set of every exercise ticked', () => {
    expect(allSetsDone([{ sets: [set(1, true)] }, { sets: [set(2, true), set(3, true)] }])).toBe(true);
    expect(allSetsDone([{ sets: [set(1, true)] }, { sets: [set(2, false)] }])).toBe(false);
  });

  it('leaves out what is being deleted', () => {
    expect(allSetsDone([{ sets: [set(1, true), set(2, false)] }], (id) => id === 2)).toBe(true);
  });

  it('is not done with nothing to do', () => {
    expect(allSetsDone([])).toBe(false);
    expect(allSetsDone([{ sets: [] }])).toBe(false);
    expect(allSetsDone([{ sets: [set(1, false)] }], () => true)).toBe(false);
  });
});

describe('exerciseChange', () => {
  const set = (weight: number | null, reps: number | null, seconds: number | null = null) => ({ type: 'normal' as const, weight, reps, seconds, rir: null, done: true });

  it('says first what changed in the load', () => {
    expect(exerciseChange([set(70, 8), set(70, 7)], [set(65, 10)], 'weight')).toEqual({ trend: 'up', label: '+5 kg', was: '65×10' });
    expect(exerciseChange([set(25, 12)], [set(27.5, 12)], 'weight')).toEqual({ trend: 'down', label: '−2,5 kg', was: '27,5×12' });
  });

  it('then in the reps, at the same load', () => {
    expect(exerciseChange([set(10, 15)], [set(10, 12)], 'weight')).toEqual({ trend: 'up', label: '+3 rip', was: '10×12' });
    expect(exerciseChange([set(null, 8)], [set(null, 10)], 'bodyweight')).toEqual({ trend: 'down', label: '−2 rip', was: '×10' });
  });

  it('counts seconds for a timed exercise', () => {
    expect(exerciseChange([set(null, null, 60)], [set(null, null, 45)], 'time')).toEqual({ trend: 'up', label: '+15 s', was: '45 s' });
  });

  it('says when nothing changed, or when there is nothing to compare with', () => {
    expect(exerciseChange([set(70, 8)], [set(70, 8)], 'weight')).toEqual({ trend: 'same', label: '=', was: null });
    expect(exerciseChange([set(70, 8)], [], 'weight')).toEqual({ trend: 'new', label: 'Nuovo', was: null });
  });

  it('leaves warm-ups and sets not done out of last time', () => {
    const warmup = { ...set(100, 1), type: 'warmup' as const };
    const notDone = { ...set(100, 1), done: false };
    expect(exerciseChange([set(70, 8)], [warmup, notDone, set(70, 8)], 'weight').trend).toBe('same');
  });
});

describe('setTrend', () => {
  it('weighs the load first, then the reps', () => {
    expect(setTrend({ weight: 30, reps: 9, seconds: null }, { weight: 27.5, reps: 10, seconds: null }, 'weight')).toBe('up');
    expect(setTrend({ weight: 14, reps: 8, seconds: null }, { weight: 14, reps: 11, seconds: null }, 'weight')).toBe('down');
    expect(setTrend({ weight: 80, reps: 10, seconds: null }, { weight: 80, reps: 10, seconds: null }, 'weight')).toBe('same');
  });
  it('compares seconds for timed sets and gives up without a set to compare', () => {
    expect(setTrend({ weight: null, reps: null, seconds: 60 }, { weight: null, reps: null, seconds: 45 }, 'time')).toBe('up');
    expect(setTrend({ weight: 80, reps: 10, seconds: null }, undefined, 'weight')).toBeNull();
  });
});
