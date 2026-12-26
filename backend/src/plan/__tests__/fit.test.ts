import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DateTime } from 'luxon';
import type { SchedTask, Window } from '../../scheduler/scheduler.js';
import { weekFits, whyNoRoom } from '../fit.js';

const ZONE = 'America/Los_Angeles';
const at = (iso: string) => DateTime.fromISO(iso, { zone: ZONE }).toMillis();
const window = (
  from: string,
  to: string,
  over: Partial<Window> = {}
): Window => ({
  start: at(from),
  end: at(to),
  name: null,
  day: from.slice(0, 10),
  ...over,
});
const task = (over: Partial<SchedTask> = {}): SchedTask => ({
  id: 't',
  priority: 2,
  remainingMin: 60,
  minChunkMin: 30,
  blocks: [],
  createdAt: 0,
  ...over,
});
const NOW = at('2027-01-13T12:00'); // a Wednesday

test('each week: what is open from now, against what is due by its end', () => {
  const weeks = weekFits({
    now: NOW,
    zone: ZONE,
    horizonEnd: at('2027-01-27T00:00'),
    windows: [
      window('2027-01-13T09:00', '2027-01-13T19:00', {
        freeMin: 60,
        freeAt: 'end',
      }),
      window('2027-01-14T09:00', '2027-01-14T21:00'),
      window('2027-01-18T09:00', '2027-01-18T19:00'),
      // The week after next is not looked at.
      window('2027-01-25T09:00', '2027-01-25T19:00'),
    ],
    busy: [{ start: at('2027-01-14T10:00'), end: at('2027-01-14T12:00') }],
    tasks: [
      task({ dueBy: at('2027-01-10T00:00'), remainingMin: 30 }), // overdue
      task({ dueBy: at('2027-01-16T00:00'), remainingMin: 120 }),
      task({ notAfter: at('2027-01-18T00:00'), remainingMin: 60 }),
      task({ dueBy: at('2027-01-20T00:00'), remainingMin: 900 }),
      task({ remainingMin: 5000 }), // whenever
      task({ notAfter: at('2027-01-15T00:00'), ownWindows: [] }),
    ],
  });
  assert.deepEqual(weeks, [
    { start: '2027-01-11', openMin: 6 * 60 + 10 * 60, mustMin: 210 },
    { start: '2027-01-18', openMin: 600, mustMin: 900 },
  ]);
});

test('a week the plan does not reach the end of is left out', () => {
  const weeks = weekFits({
    now: NOW,
    zone: ZONE,
    horizonEnd: at('2027-01-20T00:00'),
    windows: [],
    busy: [],
    tasks: [],
  });
  assert.deepEqual(
    weeks.map((w) => w.start),
    ['2027-01-11']
  );
});

test('why there was no room', () => {
  const windows = [
    window('2027-01-13T13:00', '2027-01-13T17:00'),
    window('2027-01-14T08:30', '2027-01-14T09:00', {
      name: 'personal',
      strict: true,
    }),
  ];
  const why = (t: Partial<SchedTask>, busy: [string, string][] = []) =>
    whyNoRoom(
      task(t),
      windows,
      busy.map(([a, b]) => ({ start: at(a), end: at(b) })),
      NOW
    );
  assert.equal(why({}), 'full');
  assert.equal(why({ blocks: ['focus'] }), 'hours');
  assert.equal(why({ blocks: ['personal'] }), 'full');
  assert.equal(why({ blocks: ['personal'], minChunkMin: 60 }), 'gap');
  assert.equal(why({ notBefore: at('2027-01-20T00:00') }), 'hours');
  assert.equal(why({ onlyDays: ['2027-01-14'] }), 'hours');
  assert.equal(
    why({ minChunkMin: 120, remainingMin: 180 }, [
      ['2027-01-13T14:00', '2027-01-13T16:00'],
    ]),
    'gap'
  );
  // The last bit of a task may be shorter than its smallest piece.
  assert.equal(
    why({ minChunkMin: 120, remainingMin: 45 }, [
      ['2027-01-13T14:00', '2027-01-13T16:00'],
    ]),
    'full'
  );
});
