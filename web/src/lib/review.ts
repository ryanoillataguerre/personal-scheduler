// Wording and arrangement for the Review screen.

import { dayKey, dur, plural } from '@/lib/format';
import { whyNoRoom } from '@/lib/wording';
import type { Block, ReviewHabitWeek, ReviewWeek, State } from '@/types/api';

const DAY_MS = 86_400_000;

/** "This week", "Last week", then the Monday it began: "Nov 16". */
export const weekLabel = (start: string, index: number, locale?: string): string =>
  index === 0
    ? 'This week'
    : index === 1
      ? 'Last week'
      : new Intl.DateTimeFormat(locale, {
          month: 'short',
          day: 'numeric',
          timeZone: 'UTC',
        }).format(new Date(`${start}T12:00:00Z`));

/**
 * A habit's week in words: "7 h of 10 h" for one kept by the hour, and
 * "3 of 5 days" for one kept by the sitting.
 */
export function habitAmount(h: ReviewHabitWeek): string {
  if (h.kind === 'hours') return `${dur(h.doneMin)} of ${dur(h.targetMin)}`;
  const per = h.sessionMin || 1;
  return `${Math.floor(h.doneMin / per)} of ${plural(Math.round(h.targetMin / per), 'day')}`;
}

/** How full a week was, 0 to 100. Over the goal still fills the bar. */
export const habitPercent = (h: Pick<ReviewHabitWeek, 'doneMin' | 'targetMin'>): number =>
  h.targetMin > 0 ? Math.min(100, Math.round((h.doneMin / h.targetMin) * 100)) : 0;

export interface HabitRow {
  habitId: string;
  title: string;
  /** This week, when the habit has one. */
  current: ReviewHabitWeek | null;
  /** One cell for each week, oldest first. Null where the habit had no week. */
  cells: (ReviewHabitWeek | null)[];
}

/**
 * Each habit across the weeks, for the scorecard. A habit is listed if any
 * week has it, under the name it has now, in name order.
 */
export function habitRows(weeks: ReviewWeek[]): HabitRow[] {
  const rows = new Map<string, HabitRow>();
  const oldestFirst = [...weeks].reverse();
  oldestFirst.forEach((week, i) => {
    for (const h of week.habits) {
      let row = rows.get(h.habitId);
      if (!row) {
        row = {
          habitId: h.habitId,
          title: h.title,
          current: null,
          cells: oldestFirst.map(() => null),
        };
        rows.set(h.habitId, row);
      }
      row.cells[i] = h;
      if (i === oldestFirst.length - 1) row.current = h;
    }
  });
  return [...rows.values()].sort((a, b) => a.title.localeCompare(b.title));
}

export interface Tomorrow {
  blocks: Block[];
  minutes: number;
}

/** What is planned for tomorrow, in time order. */
export function tomorrowPlan(
  S: Pick<State, 'blocks' | 'now'>,
  zone: string
): Tomorrow {
  const key = dayKey(S.now + DAY_MS, zone);
  const blocks = S.blocks
    .filter((b) => b.status === 'planned' && dayKey(b.start, zone) === key)
    .sort((a, b) => a.start - b.start);
  return {
    blocks,
    minutes: blocks.reduce((sum, b) => sum + Math.round((b.end - b.start) / 60000), 0),
  };
}

/** Blocks that have ended and are still waiting to be marked. */
export const waitingBlocks = (S: Pick<State, 'blocks' | 'now'>): Block[] =>
  S.blocks.filter((b) => b.status === 'planned' && b.end <= S.now);

export interface NoRoomLine {
  key: string;
  title: string;
  minutes: number;
  why: string | null;
}

/**
 * What the plan found no room for, with how much of each: the longest first.
 * A habit is one line, however many of its days or weeks came up short.
 */
export function noRoom(
  S: Pick<State, 'plan' | 'tasks'>
): NoRoomLine[] {
  const byId = new Map(S.tasks.map((t) => [t.id, t]));
  const lines = new Map<string, NoRoomLine>();
  for (const u of S.plan.unscheduled) {
    const task = byId.get(u.taskId);
    if (!task) continue;
    const key = task.habitId ?? task.id;
    const line = lines.get(key) ?? {
      key,
      title: task.title,
      minutes: 0,
      why: whyNoRoom(S, task),
    };
    line.minutes += u.minutes;
    lines.set(key, line);
  }
  return [...lines.values()].sort((a, b) => b.minutes - a.minutes);
}
