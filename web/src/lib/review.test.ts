import { describe, expect, it } from 'vitest';
import {
  habitAmount,
  habitPercent,
  habitRows,
  noRoom,
  tomorrowPlan,
  waitingBlocks,
  weekLabel,
} from '@/lib/review';
import type { Block, ReviewHabitWeek, ReviewWeek } from '@/types/api';

const LA = 'America/Los_Angeles';
const EN = 'en-US';
// Monday 2026-12-07, 08:00 in Los Angeles.
const NOW = Date.parse('2026-12-07T16:00:00Z');
const HOUR = 3_600_000;

const habit = (o: Partial<ReviewHabitWeek> = {}): ReviewHabitWeek => ({
  habitId: 'h1',
  title: 'LeetCode',
  kind: 'hours',
  sessionMin: 30,
  doneMin: 420,
  targetMin: 600,
  ...o,
});
const week = (start: string, habits: ReviewHabitWeek[] = []): ReviewWeek => ({
  start,
  doneMin: 0,
  missed: 0,
  skipped: 0,
  tasksDone: 0,
  habits,
});
const block = (o: Partial<Block>): Block => ({
  id: 'b',
  taskId: 't',
  start: NOW,
  end: NOW + HOUR,
  status: 'planned',
  ...o,
});

describe('wording a week', () => {
  it('names this week and last, then the Monday', () => {
    expect(weekLabel('2026-12-07', 0, EN)).toBe('This week');
    expect(weekLabel('2026-11-30', 1, EN)).toBe('Last week');
    expect(weekLabel('2026-11-23', 2, EN)).toBe('Nov 23');
  });

  it('counts a habit kept by the hour in time, and the others in days', () => {
    expect(habitAmount(habit())).toBe('7 h of 10 h');
    expect(
      habitAmount(habit({ kind: 'daily', sessionMin: 30, doneMin: 60, targetMin: 150 }))
    ).toBe('2 of 5 days');
    expect(
      habitAmount(habit({ kind: 'days', sessionMin: 45, doneMin: 45, targetMin: 45 }))
    ).toBe('1 of 1 day');
  });

  it('fills the bar by how much was done, and no further than full', () => {
    expect(habitPercent(habit())).toBe(70);
    expect(habitPercent(habit({ doneMin: 900 }))).toBe(100);
    expect(habitPercent(habit({ targetMin: 0 }))).toBe(0);
  });
});

describe('the scorecard', () => {
  it('lines each habit up across the weeks, oldest first, with gaps', () => {
    const rows = habitRows([
      week('2026-12-07', [habit({ doneMin: 100 }), habit({ habitId: 'h2', title: 'Daily Review' })]),
      week('2026-11-30', [habit({ doneMin: 200 })]),
      week('2026-11-23'),
    ]);
    expect(rows.map((r) => r.title)).toEqual(['Daily Review', 'LeetCode']);
    expect(rows[1].cells.map((c) => c?.doneMin ?? null)).toEqual([null, 200, 100]);
    expect(rows[1].current?.doneMin).toBe(100);
    expect(rows[0].cells.map((c) => !!c)).toEqual([false, false, true]);
  });

  it('has no this-week figure for a habit that only has older weeks', () => {
    const rows = habitRows([week('2026-12-07'), week('2026-11-30', [habit()])]);
    expect(rows[0].current).toBeNull();
  });
});

describe('tomorrow and what is waiting', () => {
  const S = {
    now: NOW + 2 * HOUR,
    blocks: [
      block({ id: 'ended' }),
      block({ id: 'done', status: 'done' }),
      block({ id: 'later', start: NOW + 5 * HOUR, end: NOW + 6 * HOUR }),
      block({ id: 't2', start: NOW + 27 * HOUR, end: NOW + 27.5 * HOUR }),
      block({ id: 't1', start: NOW + 25 * HOUR, end: NOW + 26 * HOUR }),
      block({ id: 'after', start: NOW + 49 * HOUR, end: NOW + 50 * HOUR }),
    ],
  };

  it("adds up tomorrow's blocks in time order", () => {
    const t = tomorrowPlan(S, LA);
    expect(t.blocks.map((b) => b.id)).toEqual(['t1', 't2']);
    expect(t.minutes).toBe(90);
  });

  it('finds the blocks that ended without being marked', () => {
    expect(waitingBlocks(S).map((b) => b.id)).toEqual(['ended']);
  });
});

describe('what found no room', () => {
  it('lists a habit once, however many of its weeks came up short', () => {
    const task = (id: string, title: string, habitId: string | null) =>
      ({ id, title, habitId, blocks: [], minChunkMin: 30 }) as never;
    const lines = noRoom({
      tasks: [
        task('a', 'Explore', 'h1'),
        task('b', 'Explore', 'h1'),
        task('c', 'Write-up', null),
      ],
      plan: {
        at: 0,
        urgent: [],
        late: [],
        lastMissed: null,
      busy: [], weeks: [],
        unscheduled: [
          { taskId: 'a', minutes: 240 },
          { taskId: 'c', minutes: 300, why: 'gap' },
          { taskId: 'b', minutes: 240 },
          { taskId: 'gone', minutes: 60 },
        ],
      } as never,
    });
    expect(lines).toEqual([
      { key: 'h1', title: 'Explore', minutes: 480, why: null },
      {
        key: 'c',
        title: 'Write-up',
        minutes: 300,
        why: 'No free stretch of 30 min',
      },
    ]);
  });
});
