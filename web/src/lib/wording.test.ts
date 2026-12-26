import { describe, expect, it } from 'vitest';
import {
  activeTag,
  allTags,
  blockNames,
  blocksText,
  dueInfo,
  fitText,
  habitRepeats,
  habitStatus,
  habitNoRoom,
  lateNotice,
  noRoomMinutes,
  stuckTasks,
  waiting,
  whyNoRoom,
} from '@/lib/wording';
import type { Habit, State, Task } from '@/types/api';

const LA = 'America/Los_Angeles';
const EN = 'en-US';
// Monday 2026-12-07, 08:00 in Los Angeles.
const NOW = Date.parse('2026-12-07T16:00:00Z');

const task = (o: Partial<Task> = {}): Task => ({
  id: 't1',
  title: 'Taxes',
  priority: 2,
  durationMin: 60,
  doneMin: 0,
  minChunkMin: 30,
  blocks: [],
  tags: [],
  notes: '',
  status: 'open',
  missedCount: 0,
  createdAt: 0,
  completedAt: null,
  habitId: null,
  dueDate: null,
  startDate: null,
  fixedAt: null,
  ...o,
});

const habit = (o: Partial<Habit> = {}): Habit => ({
  id: 'h1',
  title: 'Stretch',
  kind: 'daily',
  priority: 2,
  sessionMin: 30,
  daysPerWeek: 3,
  weeklyMin: 300,
  minChunkMin: 30,
  maxPerDayMin: null,
  blocks: [],
  tags: [],
  notes: '',
  days: [],
  timeFrom: null,
  timeTo: null,
  active: true,
  progress: {
    weekDoneMin: 0,
    weekTargetMin: 210,
    nextStart: null,
    current: 'open',
    noRoomMin: 0,
  },
  ...o,
});

const state = (o: Partial<State> = {}) =>
  ({
    now: NOW,
    tasks: [],
    habits: [],
    settings: { zone: LA, horizonDays: 14 },
    plan: { at: NOW, unscheduled: [], urgent: [], late: [], lastMissed: null, busy: [], weeks: [] },
    ...o,
  }) as unknown as State;

describe('deadlines', () => {
  it('says nothing for a task with no deadline', () => {
    expect(dueInfo(task(), state())).toBeNull();
  });

  it('names today and tomorrow, and gives the date otherwise', () => {
    expect(dueInfo(task({ dueDate: '2026-12-07' }), state(), EN)).toEqual({
      text: 'Due today',
      warn: false,
    });
    expect(dueInfo(task({ dueDate: '2026-12-08' }), state(), EN)?.text).toBe('Due tomorrow');
    expect(dueInfo(task({ dueDate: '2026-12-11' }), state(), EN)?.text).toBe('Due Fri, Dec 11');
  });

  it('warns about overdue and late work, and notes work moved to the front', () => {
    expect(dueInfo(task({ dueDate: '2026-12-04' }), state(), EN)).toEqual({
      text: 'Overdue, was due Fri, Dec 4',
      warn: true,
    });
    const late = state({ plan: { at: NOW, unscheduled: [], urgent: ['t1'], late: ['t1'], lastMissed: null, busy: [], weeks: [] } });
    expect(dueInfo(task({ dueDate: '2026-12-08' }), late, EN)).toEqual({
      text: "Due tomorrow, won't be finished in time",
      warn: true,
    });
    const urgent = state({ plan: { at: NOW, unscheduled: [], urgent: ['t1'], late: [], lastMissed: null, busy: [], weeks: [] } });
    expect(dueInfo(task({ dueDate: '2026-12-08' }), urgent, EN)).toEqual({
      text: 'Due tomorrow, moved to the front',
      warn: false,
    });
    // A finished task just states its date.
    expect(dueInfo(task({ dueDate: '2026-12-04', status: 'done' }), late, EN)).toEqual({
      text: 'Due Fri, Dec 4',
      warn: false,
    });
  });
});

describe('start dates', () => {
  it('holds an open task whose start date has not come', () => {
    expect(waiting(task({ startDate: '2026-12-08' }), NOW, LA)).toBe(true);
    expect(waiting(task({ startDate: '2026-12-07' }), NOW, LA)).toBe(false);
    expect(waiting(task({ startDate: '2026-12-08', status: 'done' }), NOW, LA)).toBe(false);
    expect(waiting(task(), NOW, LA)).toBe(false);
  });
});

describe('notices on the main screen', () => {
  const plan = (unscheduled: State['plan']['unscheduled'], late: string[] = []) => ({
    at: NOW,
    unscheduled,
    urgent: [],
    late,
    lastMissed: null,
      busy: [], weeks: [],
  });

  it('finds the one-off tasks that found no room, and how much of each', () => {
    const S = state({
      tasks: [task(), task({ id: 't2', title: 'Deck' })],
      plan: plan([
        { taskId: 't1', minutes: 90 },
        { taskId: 't2', minutes: 30 },
      ]),
    });
    expect([...noRoomMinutes(S)]).toEqual([
      ['t1', 90],
      ['t2', 30],
    ]);
    expect(noRoomMinutes(state()).size).toBe(0);
  });

  it('leaves out habits, unknown and finished tasks, and tasks waiting for a start date beyond the plan', () => {
    const S = state({
      tasks: [
        task({ id: 'habit-occurrence', habitId: 'h1' }),
        task({ id: 'finished', status: 'done' }),
        task({ id: 'far', startDate: '2026-12-21' }), // the plan reaches the 20th
        task({ id: 'near', title: 'Near', startDate: '2026-12-20' }),
      ],
      plan: plan([
        { taskId: 'habit-occurrence', minutes: 30 },
        { taskId: 'finished', minutes: 30 },
        { taskId: 'far', minutes: 60 },
        { taskId: 'gone', minutes: 60 },
      ]),
    });
    expect(noRoomMinutes(S).size).toBe(0);
    const withNear = { ...S, plan: plan([{ taskId: 'near', minutes: 60 }]) };
    expect([...noRoomMinutes(withNear)]).toEqual([['near', 60]]);
  });

  it('flags a habit with work that found no room, unless it is paused', () => {
    const short = { ...habit().progress, noRoomMin: 30 };
    expect(habitNoRoom(habit())).toBe(false);
    expect(habitNoRoom(habit({ progress: short }))).toBe(true);
    expect(habitNoRoom(habit({ active: false, progress: short }))).toBe(false);
  });

  it('lists open tasks that will miss their deadline', () => {
    const S = state({
      tasks: [
        task({ dueDate: '2026-12-08' }),
        task({ id: 't2', title: 'Done one', dueDate: '2026-12-08', status: 'done' }),
      ],
      plan: plan([], ['t1', 't2', 'gone']),
    });
    expect(lateNotice(S, EN)).toBe(
      "Won't be finished by the deadline: Taxes (due tomorrow). It's planned first; free up hours or move the deadline."
    );
    expect(lateNotice(state(), EN)).toBeNull();
  });
});

describe('named blocks and tags', () => {
  it('collects block names from usual and one-off hours', () => {
    expect(
      blockNames({
        weekly: {
          '1': [
            { start: '09:00', end: '12:00', name: 'focus' },
            { start: '13:00', end: '17:00', name: null },
          ],
        },
        overrides: { '2026-12-25': [{ start: '10:00', end: '11:00', name: 'home' }], '2026-12-26': [] },
      })
    ).toEqual(['focus', 'home']);
    expect(blocksText(['focus', 'home'])).toBe('in focus or home');
    expect(blocksText([])).toBe('');
  });

  it('collects tags from one-off tasks and habits, not from habit occurrences', () => {
    const S = state({
      tasks: [task({ tags: ['money'] }), task({ id: 'o', habitId: 'h1', tags: ['occurrence-only'] })],
      habits: [habit({ tags: ['health', 'money'] })],
    });
    expect(allTags(S)).toEqual(['health', 'money']);
  });

  it('drops a tag filter that nothing in the list has any more', () => {
    const items = [{ tags: ['money'] }, { tags: [] }];
    expect(activeTag(items, 'money')).toBe('money');
    expect(activeTag(items, 'health')).toBeNull();
    expect(activeTag(items, null)).toBeNull();
  });
});

describe('habits', () => {
  it('says how a habit repeats', () => {
    expect(habitRepeats(habit(), EN)).toBe('Every day, 30 min');
    expect(habitRepeats(habit({ days: [1, 2, 3, 4, 5] }), EN)).toBe('Every weekday, 30 min');
    expect(habitRepeats(habit({ days: [6, 7] }), EN)).toBe('Every weekend, 30 min');
    expect(
      habitRepeats(habit({ days: [1, 3, 5], timeFrom: '07:00', timeTo: '08:30' }), EN)
    ).toBe('Every Mon, Wed, Fri, 30 min, between 7:00 AM and 8:30 AM');
    expect(habitRepeats(habit({ kind: 'days', daysPerWeek: 3, sessionMin: 60 }), EN)).toBe(
      '3 days a week, 1 h each'
    );
    expect(habitRepeats(habit({ kind: 'days', daysPerWeek: 1, sessionMin: 45, days: [5] }), EN)).toBe(
      '1 day a week, 45 min each, on Fri'
    );
    expect(habitRepeats(habit({ kind: 'hours', weeklyMin: 300, maxPerDayMin: 90 }), EN)).toBe(
      '5 h a week, up to 1 h 30 min a day'
    );
  });

  it('says how the week is going and what comes next', () => {
    const next = NOW + 3_600_000; // 09:00 today
    const p = habit().progress;
    expect(habitStatus(habit({ active: false }), NOW, LA, EN)).toEqual(['Paused', '']);
    expect(
      habitStatus(habit({ progress: { ...p, weekDoneMin: 60, nextStart: next } }), NOW, LA, EN)
    ).toEqual(['This week: 2 of 7 days', 'Next: Today 9:00 AM']);
    expect(
      habitStatus(habit({ progress: { ...p, current: 'done', nextStart: next + 86_400_000 } }), NOW, LA, EN)
    ).toEqual(['This week: 0 of 7 days', 'Done for today, next Tomorrow 9:00 AM']);
    expect(habitStatus(habit({ progress: { ...p, noRoomMin: 30 } }), NOW, LA, EN)[1]).toBe(
      'No room left today'
    );
    expect(
      habitStatus(
        habit({ kind: 'hours', progress: { ...p, weekDoneMin: 90, weekTargetMin: 300, noRoomMin: 45 } }),
        NOW,
        LA,
        EN
      )
    ).toEqual(['This week: 1 h 30 min of 5 h', 'No room for 45 min of it this week']);
    // Four days a week with room for three: one is unscheduled, not the week.
    const days = { kind: 'days' as const, daysPerWeek: 4, sessionMin: 60 };
    const week = { ...p, weekTargetMin: 240, nextStart: next };
    expect(
      habitStatus(habit({ ...days, progress: { ...week, noRoomMin: 60 } }), NOW, LA, EN)
    ).toEqual(['This week: 0 of 4 days', '1 of 4 days unscheduled this week, next Today 9:00 AM']);
    expect(
      habitStatus(
        habit({ ...days, progress: { ...week, weekDoneMin: 120, noRoomMin: 60 } }),
        NOW,
        LA,
        EN
      )[1]
    ).toBe('1 of 4 days unscheduled this week, next Today 9:00 AM');
    // None of what is left fits: the week is out of room.
    expect(
      habitStatus(
        habit({ ...days, progress: { ...week, nextStart: null, weekDoneMin: 120, noRoomMin: 120 } }),
        NOW,
        LA,
        EN
      )[1]
    ).toBe('No room left this week');
    expect(habitStatus(habit({ progress: { ...p, weekTargetMin: 0, current: 'none' } }), NOW, LA, EN)).toEqual([
      'Starts next week',
      'Nothing planned',
    ]);
  });
});

describe('why a task found no room', () => {
  const says = (
    why: 'hours' | 'gap' | 'full' | undefined,
    o: Partial<Task> = {},
  ) =>
    whyNoRoom(
      { plan: { unscheduled: [{ taskId: 't1', minutes: 60, why }] } } as never,
      task(o),
    );
  it('says what is missing', () => {
    expect(says('hours')).toBe('No hours it can go in');
    expect(says('hours', { blocks: ['focus'] })).toBe('No hours named focus');
    expect(says('gap', { minChunkMin: 90 })).toBe(
      'No free stretch of 1 h 30 min',
    );
    expect(says('full')).toBe('Other work has the time');
  });
  it('says nothing it does not know', () => {
    expect(says(undefined)).toBeNull();
    expect(says('full', { id: 'other' })).toBeNull();
  });
});

describe('whether a week fits', () => {
  it('says what is open and what has to happen', () => {
    expect(
      fitText({ start: '2027-01-11', openMin: 600, mustMin: 120 }),
    ).toEqual({
      text: '10 h open, 2 h has to happen.',
      over: false,
    });
  });
  it('says when there is nothing', () => {
    expect(fitText({ start: '2027-01-11', openMin: 0, mustMin: 0 }).text).toBe(
      'no hours open, nothing due.'
    );
  });
  it('warns when more has to happen than fits', () => {
    const { text, over } = fitText({
      start: '2027-01-11',
      openMin: 60,
      mustMin: 120,
    });
    expect(over).toBe(true);
    expect(text).toContain('That is 1 h too much');
  });
});

describe('tasks that keep slipping', () => {
  it('asks about open tasks that came off the plan three times', () => {
    const tasks = [
      task({ id: 'a', missedCount: 3 }),
      task({ id: 'b', missedCount: 2 }),
      task({ id: 'c', missedCount: 5, status: 'done' }),
      task({ id: 'd', missedCount: 5, habitId: 'h' }),
    ];
    expect(stuckTasks({ tasks }).map((t) => t.id)).toEqual(['a']);
  });
});
