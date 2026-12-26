import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { at, cleanUp, makeUser } from '../../__tests__/helpers.js';
import { BadRequestError } from '../../utils/errors/index.js';
import { DEFAULT_HOURS, upgradeHours } from '../hours.js';
import HoursService from '../service.js';

const hours = new HoursService();

after(cleanUp);

test("saving hours changes only that user's hours", async () => {
  const mine = await makeUser();
  const theirs = await makeUser();
  await hours.save(
    mine,
    {
      weekly: {
        '6': [{ start: '10:00', end: '14:00', name: 'Home', strict: true }],
      },
      overrides: {
        '2026-12-01': [], // already past when saved: dropped
        '2026-12-24': [],
      },
    },
    at('2026-12-07T08:00')
  );
  const saved = await hours.get(mine);
  assert.deepEqual(saved.weekly['6'], [
    { start: '10:00', end: '14:00', name: 'home', strict: true },
  ]);
  assert.deepEqual(saved.weekly['1'], []); // a day left out is a day off
  assert.deepEqual(saved.overrides, { '2026-12-24': [] });
  assert.deepEqual(await hours.get(theirs), upgradeHours(DEFAULT_HOURS));
});

test('hours that make no sense are refused and nothing is saved', async () => {
  const userId = await makeUser();
  await assert.rejects(
    hours.save(userId, { weekly: { '1': [{ start: '12:00', end: '09:00' }] } }),
    (e: Error) =>
      e instanceof BadRequestError && /end after it starts/.test(e.message)
  );
  assert.deepEqual(await hours.get(userId), upgradeHours(DEFAULT_HOURS));
});

test('a kind of day set for a date survives saving the hours', async () => {
  const userId = await makeUser();
  const now = at('2026-12-07T08:00');
  await hours.setDay(userId, '2026-12-01', 'long', now); // past: dropped
  await hours.setDay(userId, '2026-12-08', 'long', now);
  await hours.setDay(userId, '2026-12-09', 'off', now);
  assert.deepEqual((await hours.get(userId)).days, {
    '2026-12-08': 'long',
    '2026-12-09': 'off',
  });
  // A date given one-off hours on the Hours page is no longer that kind of day.
  await hours.save(userId, { overrides: { '2026-12-09': [] } }, now);
  const saved = await hours.get(userId);
  assert.deepEqual(saved.days, { '2026-12-08': 'long' });
  assert.equal(saved.types?.length, 3);
  await assert.rejects(hours.setDay(userId, 'tomorrow', 'long', now));
  await assert.rejects(hours.setDay(userId, '2026-12-08', 'huge', now));
});
