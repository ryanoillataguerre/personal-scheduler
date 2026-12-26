import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DateTime } from 'luxon';
import {
  expandWindows,
  freeAt,
  parseHours,
  pruneOverrides,
  rangesOn,
  upgradeHours,
  withDay,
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

test('free time is kept on a block when hours are saved, read back and expanded', () => {
  const h = parseHours({
    weekly: {
      '1': [
        { start: '08:00', end: '12:00', name: 'morning', freeMin: 90 },
        { start: '19:00', end: '23:00', freeMin: '60' },
        { start: '13:00', end: '14:00', freeMin: 0 },
        // More than the block has: all of it is kept free.
        { start: '15:00', end: '16:00', freeMin: 500 },
      ],
    },
  });
  assert.deepEqual(h.weekly['1'], [
    {
      start: '08:00',
      end: '12:00',
      name: 'morning',
      strict: false,
      freeMin: 90,
    },
    { start: '19:00', end: '23:00', name: null, strict: false, freeMin: 60 },
    { start: '13:00', end: '14:00', name: null, strict: false },
    { start: '15:00', end: '16:00', name: null, strict: false, freeMin: 60 },
  ]);
  const back = upgradeHours(h);
  assert.deepEqual([back.weekly, back.overrides], [h.weekly, h.overrides]);

  const w = expandWindows(h, at('2026-11-30T07:00'), ZONE, 1);
  assert.deepEqual(
    w.map((x) => [hm(x.start), x.freeMin, x.freeAt]),
    [
      ['Mon 08:00', 90, 'start'],
      ['Mon 19:00', 60, 'end'],
      ['Mon 13:00', undefined, undefined],
      ['Mon 15:00', 60, 'end'],
    ]
  );

  for (const freeMin of [-15, 12.5, 'lots']) {
    assert.throws(() =>
      parseHours({
        weekly: { '1': [{ start: '08:00', end: '12:00', freeMin }] },
      })
    );
  }
});

test('free time is kept at the start of a morning block and the end of a later one', () => {
  assert.equal(freeAt({ start: '08:00', end: '12:00' }), 'start');
  assert.equal(freeAt({ start: '09:00', end: '13:00' }), 'start');
  // Its middle is noon or later: the end.
  assert.equal(freeAt({ start: '10:00', end: '14:00' }), 'end');
  assert.equal(freeAt({ start: '10:00', end: '18:00' }), 'end');
  assert.equal(freeAt({ start: '19:00', end: '23:59' }), 'end');
});

test('a kind of day stands in for the usual hours, and one-off hours win over it', () => {
  const nine = [{ start: '09:00', end: '17:00', name: null, strict: false }];
  let h: Hours = upgradeHours({ weekly: { '1': nine }, overrides: {} });
  h = withDay(h, '2026-11-30', 'long');
  assert.equal(rangesOn(h, '2026-11-30').at(-1)?.end, '21:00');
  assert.equal(rangesOn(h, '2026-12-07').at(-1)?.end, '17:00');
  assert.deepEqual(
    rangesOn({ ...h, overrides: { '2026-11-30': [] } }, '2026-11-30'),
    []
  );
  // Picking a kind of day replaces the one-off hours it had.
  const again = withDay(
    { ...h, overrides: { '2026-11-30': [] } },
    '2026-11-30',
    'off'
  );
  assert.equal(rangesOn(again, '2026-11-30')[0].name, 'personal');
  assert.deepEqual(withDay(again, '2026-11-30', null).days, {});
});

test('kinds of day are checked like any other hours', () => {
  const types = upgradeHours({ weekly: {}, overrides: {} }).types!;
  const sent = types.map((t) =>
    t.id === 'long'
      ? { ...t, name: ' Marathon ', ranges: [{ start: '08:00', end: '20:00' }] }
      : t
  );
  const long = parseHours({ types: sent }).types![1];
  assert.equal(long.name, 'Marathon');
  assert.equal(long.ranges[0].start, '08:00');
  assert.throws(() => parseHours({ types: sent.slice(1) }), /needs its hours/);
  assert.equal(parseHours({}).types, undefined);
});
