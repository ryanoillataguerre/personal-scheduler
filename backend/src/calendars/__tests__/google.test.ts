import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DateTime } from 'luxon';
import { decrypt, encrypt } from '../../utils/secrets.js';
import { toEvent } from '../google.js';

const ZONE = 'America/Los_Angeles';
const timed = {
  id: 'a_20270309T180000Z',
  iCalUID: 'a@google.com',
  summary: 'Standup',
  start: { dateTime: '2027-03-09T10:00:00-08:00' },
  end: { dateTime: '2027-03-09T10:15:00-08:00' },
};

test('an event at a time', () => {
  assert.deepEqual(toEvent(timed, ZONE), {
    uid: 'a@google.com',
    title: 'Standup',
    start: Date.parse('2027-03-09T18:00:00Z'),
    end: Date.parse('2027-03-09T18:15:00Z'),
    allDay: false,
    busy: true,
  });
});

test('all-day events are whole days where the user is, and can be free', () => {
  const e = toEvent(
    {
      ...timed,
      start: { date: '2027-03-12' },
      end: { date: '2027-03-13' },
      transparency: 'transparent',
    },
    ZONE
  )!;
  assert.equal(e.allDay, true);
  assert.equal(e.busy, false);
  assert.equal(
    e.start,
    DateTime.fromISO('2027-03-12', { zone: ZONE }).toMillis()
  );
  assert.equal(e.end - e.start, 86_400_000);
});

test("what is not on someone's day is left out", () => {
  const out = [
    { status: 'cancelled' },
    { eventType: 'workingLocation' },
    { attendees: [{ self: true, responseStatus: 'declined' }] },
    { extendedProperties: { private: { dayloopBlock: 'b' } } },
    { start: {} },
  ];
  for (const over of out)
    assert.equal(toEvent({ ...timed, ...over }, ZONE), null);
  const guest = { attendees: [{ responseStatus: 'declined' }] };
  assert.ok(toEvent({ ...timed, ...guest }, ZONE));
});

test('a stored sign-in reads back, and not with another key or once changed', () => {
  process.env.SECRETS_KEY = 'one';
  const stored = encrypt({ password: 'abcd' });
  assert.doesNotMatch(stored, /abcd/);
  assert.deepEqual(decrypt(stored), { password: 'abcd' });
  assert.throws(() => decrypt(stored.slice(0, -2) + 'xx'));
  assert.throws(() => decrypt('plain'));
  process.env.SECRETS_KEY = 'two';
  assert.throws(() => decrypt(stored));
  delete process.env.SECRETS_KEY;
});
