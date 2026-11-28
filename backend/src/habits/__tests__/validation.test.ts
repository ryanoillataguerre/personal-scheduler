import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHabit } from '../validation.js';

test('validation catches limits that cannot work', () => {
  const ok = { title: 'x', kind: 'days', sessionMin: 60, daysPerWeek: 3 };
  assert.throws(() => parseHabit({ ...ok, days: [1, 3] }), /at least 3 days/);
  assert.throws(
    () => parseHabit({ ...ok, timeFrom: '07:00' }),
    /both a start and an end/
  );
  assert.throws(
    () => parseHabit({ ...ok, timeFrom: '08:00', timeTo: '07:00' }),
    /after the start/
  );
  assert.throws(
    () => parseHabit({ ...ok, timeFrom: '07:00', timeTo: '07:30' }),
    /shorter than one sitting/
  );
  assert.throws(
    () =>
      parseHabit({
        title: 'x',
        kind: 'hours',
        weeklyMin: 600,
        minChunkMin: 30,
        days: [1, 2],
        timeFrom: '07:00',
        timeTo: '09:00',
      }),
    /can't reach the weekly total/
  );
  // A set time replaces named blocks.
  const timed = parseHabit({
    ...ok,
    blocks: ['focus'],
    days: [5, 1, 3, 1],
    timeFrom: '07:00',
    timeTo: '08:30',
  });
  assert.deepEqual(
    [timed.blocks, timed.days, timed.timeFrom, timed.timeTo],
    [[], [1, 3, 5], '07:00', '08:30']
  );
  assert.throws(() => parseHabit({ title: '', kind: 'daily' }), /name/);
  assert.throws(() => parseHabit({ title: 'x', kind: 'weekly' }), /repeats/);
  assert.throws(
    () =>
      parseHabit({
        title: 'x',
        kind: 'hours',
        weeklyMin: 600,
        minChunkMin: 30,
        maxPerDayMin: 60,
      }),
    /can't reach the weekly total/
  );
});
