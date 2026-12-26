import { describe, expect, test, vi } from 'vitest';
import type { Block, CalendarEvent, State, Task } from '@/types/api';
import { hourSpan, openTasks, planDays, unexplained, waitingNow } from './week';

const LA = 'America/Los_Angeles';
const at = (iso: string) => Date.parse(`${iso}:00-08:00`);
const NOW = at('2026-12-24T10:00'); // a Thursday
const nine = [{ start: '09:00', end: '17:00' }];

const task = (id: string, over: Partial<Task> = {}): Task => ({
  id, title: id, priority: 2, durationMin: 60, doneMin: 0, minChunkMin: 30,
  blocks: [], tags: [], notes: '', status: 'open', missedCount: 0, createdAt: 0,
  completedAt: null, habitId: null, dueDate: null, startDate: null, fixedAt: null,
  ...over,
});
const block = (taskId: string, start: string, end: string, status: Block['status'] = 'planned'): Block => ({
  id: `${taskId}@${start}`, taskId, start: at(start), end: at(end), status,
});
const state = (tasks: Task[], blocks: Block[], busy: [string, string][] = [], events: CalendarEvent[] = []) =>
  ({
    events,
    kept: [],
    now: NOW,
    tasks,
    blocks,
    settings: { zone: LA, horizonDays: 7 },
    hours: { weekly: { 1: nine, 2: nine, 3: nine, 4: nine, 5: nine, 6: [], 7: [] }, overrides: {} },
    plan: { busy: busy.map(([s, e]) => ({ start: at(s), end: at(e) })) },
  }) as unknown as State;

describe('planDays', () => {
  test('starts today and leaves out an empty weekend', () => {
    expect(planDays(state([], [])).map((d) => d.date)).toEqual([
      '2026-12-24', '2026-12-25', '2026-12-28', '2026-12-29', '2026-12-30',
    ]);
  });
  test('shows a weekend day that has something on it', () => {
    const S = state([task('a')], [block('a', '2026-12-26T09:00', '2026-12-26T10:00')]);
    expect(planDays(S).map((d) => d.date)).toContain('2026-12-26');
  });
  test('puts what overlaps side by side and nothing else', () => {
    const S = state(
      [task('a'), task('b'), task('c')],
      [
        block('a', '2026-12-24T11:00', '2026-12-24T12:00'),
        block('b', '2026-12-24T11:30', '2026-12-24T12:30'),
        block('c', '2026-12-24T12:30', '2026-12-24T13:00'),
      ]
    );
    expect(planDays(S)[0].items.map((i) => [i.block!.taskId, i.lane, i.lanes])).toEqual([
      ['a', 0, 2], ['b', 1, 2], ['c', 0, 1],
    ]);
  });
  test('a month of events does not make a clock for each one', () => {
    // Making them was most of the work of drawing the week.
    const events = Array.from({ length: 300 }, (_, i) => ({
      id: `e${i}`, calendarId: 'c', title: 'Call', allDay: false, blocks: true,
      start: NOW + i * 1_800_000, end: NOW + (i + 1) * 1_800_000,
    }));
    const made = vi.spyOn(Intl, 'DateTimeFormat');
    try {
      planDays(state([], [], [], events));
      expect(made.mock.calls.length).toBeLessThan(5);
    } finally {
      made.mockRestore();
    }
  });
  test('time kept for someone is on its day, weekend or not', () => {
    const kept = {
      id: 'k', personId: 'p', name: 'Sam', clash: null,
      start: at('2026-12-26T14:00'), end: at('2026-12-26T17:00'),
    };
    const days = planDays({ ...state([], []), kept: [kept] });
    const day = days.find((d) => d.date === '2026-12-26')!;
    expect(day.items.map((i) => [i.kept?.name, i.a, i.b])).toEqual([['Sam', 840, 1020]]);
  });
  test('splits busy time that runs past midnight across its days', () => {
    const S = state([], [], [['2026-12-24T22:00', '2026-12-25T02:00']]);
    const days = planDays(S);
    expect(days[0].items.map((i) => [i.a, i.b])).toEqual([[1320, 1440]]);
    expect(days[1].items.map((i) => [i.a, i.b])).toEqual([[0, 120]]);
  });
});

test('hourSpan fits the hours in use, and an all-day event does not stretch it', () => {
  const S = state([], [], [['2026-12-24T00:00', '2026-12-25T00:00']]);
  expect(hourSpan(planDays(S), null)).toEqual([8, 18]);
  expect(hourSpan(planDays(S), 60)).toEqual([0, 18]);
});

test('openTasks goes by priority, then by what comes next', () => {
  const S = state(
    [task('low', { priority: 4 }), task('later'), task('sooner'), task('top', { priority: 1 }),
     task('event', { fixedAt: '2026-12-24T12:00', priority: 1 }), task('habit', { habitId: 'h' }),
     task('done', { status: 'done' })],
    [block('sooner', '2026-12-24T11:00', '2026-12-24T12:00'), block('later', '2026-12-25T11:00', '2026-12-25T12:00')]
  );
  expect(openTasks(S).map((t) => t.task.id)).toEqual(['top', 'sooner', 'later', 'low']);
});

test('waitingNow has what is under way or unmarked, and never an event', () => {
  const S = state(
    [task('past'), task('now'), task('next'), task('event', { fixedAt: '2026-12-24T09:30' })],
    [
      block('past', '2026-12-24T09:00', '2026-12-24T09:50'),
      block('event', '2026-12-24T09:30', '2026-12-24T10:30'),
      block('now', '2026-12-24T09:50', '2026-12-24T10:30'),
      block('next', '2026-12-24T10:30', '2026-12-24T11:00'),
    ]
  );
  expect(waitingNow(S).map((w) => w.task.id)).toEqual(['past', 'now']);
});

const event = (title: string, start: string, end: string, over: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id: title, calendarId: 'c', title, start: at(start), end: at(end), allDay: false, blocks: true, ...over,
});

describe('events from the calendars', () => {
  test('are drawn by name in place of plain busy time', () => {
    const S = state([], [], [['2026-12-24T13:00', '2026-12-24T15:00']], [
      event('Dentist', '2026-12-24T13:00', '2026-12-24T14:00'),
    ]);
    expect(planDays(S)[0].items.map((i) => [i.event?.title ?? 'busy', i.a, i.b])).toEqual([
      ['Dentist', 780, 840], ['busy', 840, 900],
    ]);
  });
  test('go above the hours when they last all day, and bring a weekend in when they do not', () => {
    const S = state([], [], [], [
      event('Holiday', '2026-12-24T00:00', '2026-12-27T00:00', { allDay: true, blocks: false }),
      event('Brunch', '2026-12-27T11:00', '2026-12-27T12:00'),
    ]);
    const days = planDays(S);
    expect(days[0].allDay.map((e) => e.title)).toEqual(['Holiday']);
    expect(days[0].items).toEqual([]);
    expect(days.map((d) => d.date)).toContain('2026-12-27');
    expect(days.map((d) => d.date)).not.toContain('2026-12-26');
  });
  test('only account for time they block', () => {
    const busy = [{ start: 0, end: 10 }];
    expect(unexplained(busy, [{ start: 2, end: 4, blocks: false }])).toEqual(busy);
    expect(unexplained(busy, [{ start: 2, end: 4, blocks: true }, { start: 9, end: 20, blocks: true }])).toEqual([
      { start: 0, end: 2 }, { start: 4, end: 9 },
    ]);
  });
});
