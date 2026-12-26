// Whether the weeks ahead fit, and why something did not. It reads the same
// hours, busy time and tasks as the planner, and like it has no I/O or clock.
import { DateTime } from 'luxon';
import {
  fits,
  type Interval,
  plannable,
  type SchedTask,
  type Window,
} from '../scheduler/scheduler.js';

const MIN = 60_000;

/** One week's hours against what has to happen in it. */
export interface WeekFit {
  /** Its Monday, "YYYY-MM-DD". */
  start: string;
  /** Hours still open, less events, time for people and time kept free. */
  openMin: number;
  /** Work due by its end: deadlines, and habits for its days. */
  mustMin: number;
}

/**
 * Why a task found no room.
 * hours: there are no hours it may go in, by name, day or date.
 * gap: there are, but no stretch as long as its smallest piece.
 * full: there is such a stretch, and other work has it.
 */
export type NoRoom = 'hours' | 'gap' | 'full';

const clip = (i: Interval, from: number, to: number): Interval => ({
  start: Math.max(i.start, from),
  end: Math.min(i.end, to),
});
const length = (i: Interval) => Math.max(0, i.end - i.start) / MIN;

/** The latest a task may be done: its deadline, or the end of its habit's day or week. */
const limit = (t: SchedTask): number =>
  Math.min(t.dueBy ?? Infinity, t.notAfter ?? Infinity);

/** This week and the next, as far as the plan reaches to the end of them. */
export function weekFits(input: {
  now: number;
  zone: string;
  horizonEnd: number;
  tasks: SchedTask[];
  windows: Window[];
  busy: Interval[];
}): WeekFit[] {
  const { now, zone, horizonEnd, tasks, windows, busy } = input;
  const out: WeekFit[] = [];
  // What is overdue already has to happen this week.
  let after = -Infinity;
  for (let i = 0; i < 2; i++) {
    const monday = DateTime.fromMillis(now, { zone })
      .startOf('week')
      .plus({ weeks: i });
    const end = monday.plus({ weeks: 1 }).toMillis();
    if (end > horizonEnd) break;
    const from = Math.max(now, monday.toMillis());
    const open = windows
      .flatMap((w) => plannable(w, busy))
      .reduce((sum, p) => sum + length(clip(p, from, end)), 0);
    const must = tasks
      // One with a set time of its own takes nothing from the hours.
      .filter((t) => !t.ownWindows && limit(t) > after && limit(t) <= end)
      .reduce((sum, t) => sum + t.remainingMin, 0);
    out.push({
      start: monday.toISODate()!,
      openMin: Math.round(open),
      mustMin: Math.round(must),
    });
    after = end;
  }
  return out;
}

/** Why the planner found no room for a task, or for the rest of it. */
export function whyNoRoom(
  task: SchedTask,
  windows: Window[],
  busy: Interval[],
  now: number
): NoRoom {
  const from = Math.max(now, task.notBefore ?? 0);
  const to = task.notAfter ?? Infinity;
  const open: Interval[][] = task.ownWindows
    ? task.ownWindows.map((w) => plannable({ ...w, name: null }, busy))
    : windows
        .filter(
          (w) =>
            fits(task, w) &&
            (!task.onlyDays || task.onlyDays.includes(w.day ?? '')) &&
            length(clip(w, from, to)) > 0
        )
        .map((w) => plannable(w, busy));
  if (!open.length) return 'hours';
  const longest = Math.max(
    0,
    ...open.flat().map((p) => length(clip(p, from, to)))
  );
  return longest < Math.min(task.minChunkMin, task.remainingMin)
    ? 'gap'
    : 'full';
}
