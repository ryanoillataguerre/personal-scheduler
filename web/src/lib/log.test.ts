import { describe, expect, it } from 'vitest';
import {
  loggedBlock,
  logRest,
  logStanding,
  logTitle,
  logWhole,
} from '@/lib/log';
import type { Block, Habit, State, Task } from '@/types/api';

const LA = 'America/Los_Angeles';
const EN = 'en-US';
// Monday 2026-12-07, 08:00 in Los Angeles.
const NOW = Date.parse('2026-12-07T16:00:00Z');
const S = { now: NOW, settings: { zone: LA } } as State;

const task = (o: Partial<Task> = {}) =>
  ({ id: 't1', title: 'Essay', durationMin: 120, doneMin: 30, habitId: null, ...o }) as Task;

const habit = (o: Partial<Habit> = {}) =>
  ({
    id: 'h1',
    title: 'Leetcode',
    kind: 'hours',
    sessionMin: 30,
    weeklyMin: 600,
    active: true,
    progress: {
      weekDoneMin: 180,
      weekTargetMin: 600,
      nextStart: null,
      current: 'open',
      noRoomMin: 0,
    },
    ...o,
  }) as Habit;

const block = (o: Partial<Block> = {}): Block => ({
  id: 'b1',
  taskId: 't1',
  start: NOW - 3_600_000,
  end: NOW,
  status: 'done',
  ...o,
});

describe('what the log sheet says', () => {
  it('names the task or habit and where it stands', () => {
    const t = { kind: 'task', task: task() } as const;
    const h = { kind: 'habit', habit: habit() } as const;
    expect([logTitle(t), logStanding(t, S, EN)]).toEqual(['Essay', '1 h 30 min left']);
    expect([logTitle(h), logStanding(h, S, EN)]).toEqual([
      'Leetcode',
      'This week: 3 h of 10 h',
    ]);
  });

  it('offers all that is left of a task', () => {
    expect(logWhole({ kind: 'task', task: task() })).toEqual({
      label: 'All of it, 1 h 30 min',
      minutes: 90,
    });
  });

  it('offers one sitting of a habit kept by the day', () => {
    for (const kind of ['daily', 'days'] as const) {
      expect(logWhole({ kind: 'habit', habit: habit({ kind, sessionMin: 45 }) })).toEqual({
        label: 'Whole session, 45 min',
        minutes: 45,
      });
    }
  });

  it('offers one sitting of a habit kept by the hour, not the rest of its week', () => {
    expect(logWhole({ kind: 'habit', habit: habit({ minChunkMin: 60 }) })).toEqual({
      label: 'One sitting, 1 h',
      minutes: 60,
    });
  });

  it('offers nothing for a task with nothing left', () => {
    expect(logWhole({ kind: 'task', task: task({ doneMin: 120 }) })).toBeNull();
  });

  it('offers the rest of the week as a lesser choice, for a habit kept by the hour', () => {
    expect(logRest({ kind: 'habit', habit: habit() })).toEqual({
      label: 'Log the rest of the week, 7 h',
      minutes: 420,
    });
    expect(logRest({ kind: 'habit', habit: habit({ kind: 'daily' }) })).toBeNull();
    expect(logRest({ kind: 'task', task: task() })).toBeNull();
  });

  it('offers no rest of the week when nothing is left, or more than a day is', () => {
    const p = habit().progress;
    const over = habit({ progress: { ...p, weekDoneMin: 660 } });
    const far = habit({ progress: { ...p, weekDoneMin: 0, weekTargetMin: 3000 } });
    expect(logRest({ kind: 'habit', habit: over })).toBeNull();
    expect(logRest({ kind: 'habit', habit: far })).toBeNull();
  });
});

describe('finding the block that logging added, for Undo', () => {
  it('is the new done block on the task', () => {
    const before = { blocks: [block({ id: 'old' })] };
    const after = {
      tasks: [task()],
      blocks: [
        block({ id: 'old' }),
        block({ id: 'replanned', status: 'planned' }),
        block({ id: 'other-task', taskId: 't2' }),
        block({ id: 'new' }),
      ],
    };
    expect(loggedBlock({ kind: 'task', task: task() }, before, after)?.id).toBe('new');
  });

  it("is the new done block on one of the habit's occurrences", () => {
    const after = {
      tasks: [task({ id: 'occ', habitId: 'h1' }), task({ id: 'else', habitId: 'h2' })],
      blocks: [block({ id: 'theirs', taskId: 'else' }), block({ id: 'new', taskId: 'occ' })],
    };
    expect(loggedBlock({ kind: 'habit', habit: habit() }, { blocks: [] }, after)?.id).toBe('new');
  });

  it('is nothing when no such block came back', () => {
    const same = { tasks: [task()], blocks: [block()] };
    expect(loggedBlock({ kind: 'task', task: task() }, same, same)).toBeUndefined();
  });
});
