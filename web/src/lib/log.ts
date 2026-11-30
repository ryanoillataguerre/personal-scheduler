// Logging time: work done away from the plan, recorded on a task or habit.
// Pure functions of the state, so they can be tested without a browser.
import type { Block, Habit, State, Task } from '@/types/api';
import { dur } from './format';
import { habitStatus } from './wording';

/** What time is being logged on. */
export type LogTarget =
  | { kind: 'task'; task: Task }
  | { kind: 'habit'; habit: Habit };

/** The amounts offered at a tap, in minutes. */
export const LOG_AMOUNTS = [15, 30, 45, 60, 90, 120];

/** The most that can be logged in one go: a whole day. */
export const LOG_MAX_MIN = 1440;

export const logTitle = (target: LogTarget): string =>
  target.kind === 'task' ? target.task.title : target.habit.title;

/** Where the task or habit stands before anything is logged. */
export function logStanding(
  target: LogTarget,
  S: Pick<State, 'now' | 'settings'>,
  locale?: string
): string {
  if (target.kind === 'task') {
    const t = target.task;
    return `${dur(Math.max(0, t.durationMin - t.doneMin))} left`;
  }
  return habitStatus(target.habit, S.now, S.settings.zone, locale)[0];
}

/**
 * The amount most likely to be meant, offered as the main button: all that is
 * left of a task, one sitting of a habit kept by the day, or one piece of a
 * habit kept by the hour. Null when there is no such amount to offer.
 */
export function logWhole(
  target: LogTarget
): { label: string; minutes: number } | null {
  let label: string;
  let minutes: number;
  if (target.kind === 'task') {
    label = 'All of it';
    minutes = target.task.durationMin - target.task.doneMin;
  } else if (target.habit.kind === 'hours') {
    label = 'One sitting';
    minutes = target.habit.minChunkMin;
  } else {
    label = 'Whole session';
    minutes = target.habit.sessionMin;
  }
  if (minutes <= 0 || minutes > LOG_MAX_MIN) return null;
  return { label: `${label}, ${dur(minutes)}`, minutes };
}

/**
 * For a habit kept by the hour, all that is left of this week. It is offered
 * as a smaller choice below the others: it is often many hours, and rarely
 * what was just done. Null for anything else, or when nothing is left.
 */
export function logRest(
  target: LogTarget
): { label: string; minutes: number } | null {
  if (target.kind !== 'habit' || target.habit.kind !== 'hours') return null;
  const p = target.habit.progress;
  const minutes = p.weekTargetMin - p.weekDoneMin;
  if (minutes <= 0 || minutes > LOG_MAX_MIN) return null;
  return { label: `Log the rest of the week, ${dur(minutes)}`, minutes };
}

/**
 * The done block that logging just added: the one in `after` that `before`
 * did not have, on this task or on an occurrence of this habit. It is what
 * "Undo" takes back.
 */
export function loggedBlock(
  target: LogTarget,
  before: Pick<State, 'blocks'>,
  after: Pick<State, 'blocks' | 'tasks'>
): Block | undefined {
  const known = new Set(before.blocks.map((b) => b.id));
  const mine = new Set(
    target.kind === 'task'
      ? [target.task.id]
      : after.tasks
          .filter((t) => t.habitId === target.habit.id)
          .map((t) => t.id)
  );
  return after.blocks.find(
    (b) => b.status === 'done' && !known.has(b.id) && mine.has(b.taskId)
  );
}
