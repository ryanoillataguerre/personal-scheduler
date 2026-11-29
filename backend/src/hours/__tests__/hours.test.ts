import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DateTime } from 'luxon';
import {
  expandWindows,
  parseHours,
  pruneOverrides,
  upgradeHours,
  type Hours,
} from '../hours.js';

const ZONE = 'America/Los_Angeles';
const at = (iso: string) => DateTime.fromISO(iso, { zone: ZONE }).toMillis();
const hm = (ms: number) =>
  DateTime.fromMillis(ms, { zone: ZONE }).toFormat('ccc HH:mm');

test('strict is kept only on named blocks when hours are saved', () => {
  const h = parseHours({
    weekly: {
      '1': [
        { start: '17:00', end: '18:00', name: 'Review', strict: true },
        { start: '10:00', end: '12:00', strict: true }, // no name: nothing could ever pick it
      ],
    },
  });
  assert.deepEqual(h.weekly['1'], [
    { start: '17:00', end: '18:00', name: 'review', strict: true },
    { start: '10:00', end: '12:00', name: null, strict: false },
  ]);
  const w = expandWindows(h, at('2026-11-30T08:00'), ZONE, 1);
  assert.deepEqual(
    w.map((x) => [x.name, x.strict]),
    [
      ['review', true],
      [null, false],
    ]
  );
});

test('hours expand per weekday, with date overrides and DST handled', () => {
  const hours: Hours = parseHours({
    // Monday uses the old "location" key, which hours saved by earlier versions still have.
    weekly: {
      '1': [{ start: '09:00', end: '12:00', location: 'Home' }],
      '7': [{ start: '10:00', end: '11:00' }],
    },
    overrides: {
      '2026-12-01': [{ start: '18:00', end: '20:00', name: 'Office' }],
      '2026-12-07': [],
    },
  });
  const w = expandWindows(hours, at('2026-11-30T08:00'), ZONE, 8);
  assert.deepEqual(
    w.map((x) => `${hm(x.start)}-${hm(x.end).slice(4)} ${x.name}`),
    ['Mon 09:00-12:00 home', 'Tue 18:00-20:00 office', 'Sun 10:00-11:00 null']
  );
  // Spring-forward Sunday 2027-03-14: 10:00 local is still 10:00 local.
  const dst = expandWindows(hours, at('2027-03-14T00:30'), ZONE, 1);
  assert.equal(hm(dst[0].start), 'Sun 10:00');
});

test('rejects bad hours', () => {
  assert.throws(() =>
    parseHours({ weekly: { '1': [{ start: '12:00', end: '09:00' }] } })
  );
  assert.throws(() =>
    parseHours({ weekly: { '1': [{ start: '9am', end: '10:00' }] } })
  );
});

test('hours saved by an earlier version read their "location" as the block name', () => {
  const day = [
    { start: '10:00', end: '17:00', location: 'home' },
    { start: '17:00', end: '18:00', location: 'review' },
  ];
  const stored = { weekly: { '1': day, '6': [] }, overrides: {} };
  assert.deepEqual(upgradeHours(stored as unknown as Hours).weekly['1'], [
    { start: '10:00', end: '17:00', name: 'home', strict: false },
    { start: '17:00', end: '18:00', name: 'review', strict: false },
  ]);
});

test('one-off days that have passed are dropped when hours are saved', () => {
  const hours = parseHours({
    weekly: {},
    overrides: {
      '2026-11-29': [],
      '2026-11-30': [{ start: '09:00', end: '10:00' }],
      '2026-12-05': [],
    },
  });
  const kept = pruneOverrides(hours, at('2026-11-30T23:30'), ZONE);
  assert.deepEqual(Object.keys(kept.overrides), ['2026-11-30', '2026-12-05']);
});
