import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { at, cleanUp, makeUser } from '../../__tests__/helpers.js';
import { BadRequestError } from '../../utils/errors/index.js';
import { DEFAULT_HOURS } from '../hours.js';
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
  assert.deepEqual(await hours.get(theirs), DEFAULT_HOURS);
});

test('hours that make no sense are refused and nothing is saved', async () => {
  const userId = await makeUser();
  await assert.rejects(
    hours.save(userId, { weekly: { '1': [{ start: '12:00', end: '09:00' }] } }),
    (e: Error) =>
      e instanceof BadRequestError && /end after it starts/.test(e.message)
  );
  assert.deepEqual(await hours.get(userId), DEFAULT_HOURS);
});
