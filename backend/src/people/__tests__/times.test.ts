import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DateTime } from 'luxon';
import { DEFAULT_HOURS, DEFAULT_TYPES, type Hours } from '../../hours/hours.js';
import { mentions, openSlots, standing } from '../times.js';

const ZONE = 'America/Los_Angeles';
const at = (iso: string) => DateTime.fromISO(iso, { zone: ZONE }).toMillis();
const text = (ms: number) =>
  DateTime.fromMillis(ms, { zone: ZONE }).toFormat('ccc HH:mm');
const span = (from: string, to: string) => ({ start: at(from), end: at(to) });

// Monday 2027-01-11. Long on Monday, Wednesday and Friday, short between.
const hours: Hours = {
  ...DEFAULT_HOURS,
  types: DEFAULT_TYPES,
  days: {
    '2027-01-11': 'long',
    '2027-01-12': 'short',
    '2027-01-13': 'long',
    '2027-01-14': 'short',
    '2027-01-15': 'long',
    '2027-01-16': 'off',
    '2027-01-17': 'off',
  },
};
const week = { from: at('2027-01-11T07:00'), to: at('2027-01-18T00:00') };

test('evenings of short days and weekend afternoons are open, long days are not', () => {
  const slots = openSlots({
    hours,
    zone: ZONE,
    ...week,
    minutes: 180,
    taken: [],
  });
  assert.deepEqual(
    slots.map((s) => text(s.start)),
    ['Tue 19:30', 'Thu 19:30', 'Sat 14:00', 'Sun 14:00']
  );
  assert.ok(slots.every((s) => s.end - s.start === 180 * 60_000));
});

test('what is taken moves a free day along and closes an evening', () => {
  const slots = openSlots({
    hours,
    zone: ZONE,
    ...week,
    minutes: 120,
    taken: [
      span('2027-01-12T21:00', '2027-01-12T22:00'),
      span('2027-01-16T15:00', '2027-01-16T16:00'),
    ],
  });
  assert.deepEqual(
    slots.map((s) => text(s.start)),
    ['Thu 19:30', 'Sat 18:00', 'Sun 14:00']
  );
});

test('nothing already gone is offered', () => {
  const slots = openSlots({
    hours,
    zone: ZONE,
    from: at('2027-01-16T14:30'),
    to: week.to,
    minutes: 60,
    taken: [],
  });
  assert.deepEqual(
    slots.map((s) => text(s.start)),
    ['Sat 18:00', 'Sun 14:00']
  );
});

test('a name counts as a whole word', () => {
  assert.ok(mentions('Dinner with Sam', 'sam'));
  assert.ok(mentions("Sam's birthday", 'Sam'));
  assert.ok(mentions('Call: Mary Ann!', 'mary ann'));
  assert.ok(!mentions('Same time next week', 'Sam'));
  assert.ok(!mentions('Anything', ' '));
  assert.ok(mentions('Café con José', 'José'));
});

test('several times a week: what is missing, counting done and planned', () => {
  const r = { times: 3, weeks: 1, createdAt: at('2027-01-01T00:00') };
  const s = standing(
    r,
    [
      span('2027-01-12T19:30', '2027-01-12T22:00'),
      span('2027-01-16T14:00', '2027-01-16T17:00'),
      span('2027-01-19T19:30', '2027-01-19T22:00'),
    ],
    at('2027-01-13T09:00'),
    ZONE
  );
  assert.deepEqual(s.missing, [1, 2]);
  assert.equal(s.lastAt, at('2027-01-12T19:30'));
  assert.equal(s.nextAt, at('2027-01-16T14:00'));
  assert.equal(s.overdue, false);
});

test('every few weeks: due counted from the last time, and quiet once planned', () => {
  const r = { times: 1, weeks: 3, createdAt: at('2026-11-01T00:00') };
  const now = at('2027-01-13T09:00');
  const last = span('2026-12-20T18:00', '2026-12-20T20:00');
  const late = standing(r, [last], now, ZONE);
  assert.equal(late.dueAt, at('2027-01-10T18:00'));
  assert.ok(late.overdue);
  assert.deepEqual(late.missing, [1, 0]);

  const planned = standing(
    r,
    [last, span('2027-01-17T14:00', '2027-01-17T16:00')],
    now,
    ZONE
  );
  assert.ok(!planned.overdue);
  assert.deepEqual(planned.missing, [0, 0]);

  // Due next week: asked for then and not now.
  const soon = standing(
    r,
    [span('2026-12-30T18:00', '2026-12-30T20:00')],
    now,
    ZONE
  );
  assert.deepEqual(soon.missing, [0, 1]);
});
