// Marking a block on the main screen: what to ask before Done, and where a block
// that is put off can go.

import { dayKey, weekdayOf } from '@/lib/format';
import { LOG_AMOUNTS } from '@/lib/log';
import type { Block, Habit, Task } from '@/types/api';

const DAY_MS = 86_400_000;

/** Which question the mark sheet is asking. */
export type MarkMode = 'finish' | 'part' | 'later';

/** More time to ask for when a task turns out longer than planned, in minutes. */
export const MORE_AMOUNTS = [30, 60, 120];

export const blockMinutes = (b: Pick<Block, 'start' | 'end'>): number =>
  Math.round((b.end - b.start) / 60000);

/**
 * Whether marking this block done uses up the task's time, which would finish
 * it. Only a task of your own: a habit has no length to run out.
 */
export const finishesTask = (
  b: Pick<Block, 'start' | 'end'>,
  t: Pick<Task, 'habitId' | 'durationMin' | 'doneMin'>
): boolean => !t.habitId && t.durationMin - t.doneMin <= blockMinutes(b);

/** The amounts to offer for "Did part": each shorter than the block itself. */
export const partAmounts = (b: Pick<Block, 'start' | 'end'>): number[] =>
  LOG_AMOUNTS.filter((m) => m < blockMinutes(b));

export interface LaterChoices {
  /** Tomorrow's date, when the work can wait until then. */
  tomorrow: string | null;
  /** The first day that can be picked, when any later day can be. */
  pickFrom: string | null;
}

/**
 * Where a block that is put off can go, besides later today. A task can wait
 * for any day. A habit has to stay inside its day or its week, which starts
 * on Monday: a daily one cannot move at all, and the others not on a Sunday.
 */
export function laterChoices(
  habit: Pick<Habit, 'kind'> | null | undefined,
  now: number,
  zone: string
): LaterChoices {
  const today = dayKey(now, zone);
  const tomorrow = dayKey(now + DAY_MS, zone);
  if (!habit) return { tomorrow, pickFrom: tomorrow };
  const movable = habit.kind !== 'daily' && weekdayOf(today) !== 7;
  return { tomorrow: movable ? tomorrow : null, pickFrom: null };
}
