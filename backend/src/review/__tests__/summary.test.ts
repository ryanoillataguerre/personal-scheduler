import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DateTime } from 'luxon';
import {
  REVIEW_WEEKS,
  reviewFrom,
  summarize,
  type DoneRow,
  type OccurrenceRow,
  type OutcomeRow,
} from '../summary.js';

const ZONE = 'America/Los_Angeles';
const at = (iso: string) => DateTime.fromISO(iso, { zone: ZONE }).toMillis();
// Wednesday 2026-12-09, 17:00.
const NOW = at('2026-12-09T17:00');

const done = (o: Partial<DoneRow> & { start: number }): DoneRow => ({
  taskId: 't1',
  habitId: null,
  title: 'Task',
  tags: [],
  minutes: 60,
  ...o,
});
const outcome = (o: Partial<OutcomeRow> & { start: number }): OutcomeRow => ({
  id: String(o.start),
  taskId: 't1',
  habitId: null,
  title: 'Task',
  kind: 'missed',
  end: o.start + 3_600_000,
  ...o,
});
const occurrence = (
  o: Partial<OccurrenceRow> & { periodStart: number }
): OccurrenceRow => ({
  habitId: 'h1',
  title: 'LeetCode',
  kind: 'hours',
  sessionMin: 30,
  durationMin: 600,
  doneMin: 0,
  ...o,
});
const empty = {
  now: NOW,
  zone: ZONE,
  done: [],
  outcomes: [],
  occurrences: [],
  finished: [],
};

test('the weeks start on Monday, this one first', () => {
  assert.equal(reviewFrom(NOW, ZONE), at('2026-11-02T00:00'));
  const r = summarize(empty);
  assert.equal(r.weeks.length, REVIEW_WEEKS);
  assert.deepEqual(
    r.weeks.map((w) => w.start),
    [
      '2026-12-07',
      '2026-11-30',
      '2026-11-23',
      '2026-11-16',
      '2026-11-09',
      '2026-11-02',
    ]
  );
  assert.deepEqual(r.today, { doneMin: 0, items: [], byTag: [], outcomes: [] });
});

test("today adds up a habit's blocks into one line, most time first", () => {
  const r = summarize({
    ...empty,
    done: [
      done({
        start: at('2026-12-09T10:00'),
        taskId: 'a',
        habitId: 'h1',
        title: 'LeetCode',
        tags: ['prep'],
        minutes: 45,
      }),
      done({
        start: at('2026-12-09T13:00'),
        taskId: 'b',
        habitId: 'h1',
        title: 'LeetCode',
        tags: ['prep'],
        minutes: 60,
      }),
      done({
        start: at('2026-12-09T11:00'),
        taskId: 'c',
        title: 'Referral',
        tags: ['job hunt', 'prep'],
        minutes: 30,
      }),
      // Yesterday, and late last night: neither is today.
      done({
        start: at('2026-12-08T23:30'),
        taskId: 'd',
        title: 'Late',
        minutes: 20,
      }),
    ],
  });
  assert.equal(r.today.doneMin, 135);
  assert.deepEqual(
    r.today.items.map((i) => [i.title, i.minutes, i.habitId]),
    [
      ['LeetCode', 105, 'h1'],
      ['Referral', 30, null],
    ]
  );
  assert.deepEqual(r.today.byTag, [
    { tag: 'prep', minutes: 135 },
    { tag: 'job hunt', minutes: 30 },
  ]);
  // This week's total includes yesterday.
  assert.equal(r.weeks[0].doneMin, 155);
});

test('missed and skipped blocks are listed for today and counted by week', () => {
  const r = summarize({
    ...empty,
    outcomes: [
      outcome({ start: at('2026-12-09T14:00'), kind: 'skipped', title: 'B' }),
      outcome({ start: at('2026-12-09T09:00'), title: 'A' }),
      outcome({ start: at('2026-12-07T09:00') }),
      outcome({ start: at('2026-12-06T09:00') }), // Sunday: last week
      outcome({ start: at('2026-10-01T09:00') }), // before the weeks shown
    ],
  });
  assert.deepEqual(
    r.today.outcomes.map((o) => [o.title, o.kind]),
    [
      ['A', 'missed'],
      ['B', 'skipped'],
    ]
  );
  assert.deepEqual(
    r.weeks.slice(0, 2).map((w) => [w.missed, w.skipped]),
    [
      [2, 1],
      [1, 0],
    ]
  );
});

test('a habit week adds up its occurrences, a daily one a day at a time', () => {
  const r = summarize({
    ...empty,
    occurrences: [
      occurrence({ periodStart: at('2026-12-07T00:00'), doneMin: 700 }),
      occurrence({ periodStart: at('2026-11-30T00:00'), doneMin: 240 }),
      // A daily habit: three days of this week, one run long, one not done.
      ...['2026-12-07', '2026-12-08', '2026-12-09'].map((d, i) =>
        occurrence({
          habitId: 'h2',
          title: 'Daily Review',
          kind: 'daily',
          periodStart: at(`${d}T00:00`),
          durationMin: 30,
          doneMin: [30, 90, 0][i],
        })
      ),
    ],
  });
  assert.deepEqual(
    r.weeks[0].habits.map((h) => [h.title, h.doneMin, h.targetMin]),
    [
      ['Daily Review', 60, 90],
      // Over the goal counts in full for a habit kept by the hour.
      ['LeetCode', 700, 600],
    ]
  );
  assert.deepEqual(
    r.weeks[1].habits.map((h) => [h.title, h.doneMin, h.targetMin]),
    [['LeetCode', 240, 600]]
  );
});

test('finished tasks are counted in the week they were finished', () => {
  const r = summarize({
    ...empty,
    finished: [
      { completedAt: at('2026-12-08T12:00') },
      { completedAt: at('2026-12-09T09:00') },
      { completedAt: at('2026-11-25T09:00') },
    ],
  });
  assert.deepEqual(
    r.weeks.map((w) => w.tasksDone),
    [2, 0, 1, 0, 0, 0]
  );
});
