import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { DateTime } from 'luxon';
import {
  addTask,
  at,
  cleanUp,
  makeUser,
  signIn,
  startApi,
  ZONE,
  type Api,
} from '../../__tests__/helpers.js';
import { DEFAULT_HOURS } from '../../hours/hours.js';
import HoursService from '../../hours/service.js';
import PlanService from '../../plan/service.js';
import dbClient from '../../utils/prisma.js';
import PeopleService from '../service.js';

let api: Api;
before(async () => void (api = await startApi()));
after(async () => {
  await api.close();
  await cleanUp();
});

const people = new PeopleService();
const text = (ms: number) =>
  DateTime.fromMillis(ms, { zone: ZONE }).toFormat('ccc HH:mm');
// The Sunday before the first week, when the week is laid out.
const SUNDAY = at('2027-01-10T17:00');

async function week(userId: string) {
  const hours = new HoursService();
  const types = ['long', 'short', 'long', 'short', 'long', 'off', 'off'];
  for (const [i, type] of types.entries()) {
    await hours.setDay(userId, `2027-01-${11 + i}`, type, SUNDAY);
  }
}

test('the week is laid out around people first, and work goes around them', async () => {
  const userId = await makeUser();
  await week(userId);
  await people.create(
    userId,
    { name: 'Partner', times: 3, weeks: 1, sessionMin: 180 },
    SUNDAY
  );
  await people.create(
    userId,
    { name: 'Friends', times: 1, weeks: 1, sessionMin: 120 },
    SUNDAY
  );
  await people.place(userId, 1, SUNDAY);
  const { kept, people: list } = await people.overview(userId, SUNDAY);
  assert.deepEqual(
    kept.map((k) => `${k.name} ${text(k.start)}`),
    [
      'Partner Tue 19:30',
      'Partner Thu 19:30',
      'Partner Sat 14:00',
      'Friends Sun 14:00',
    ]
  );
  assert.deepEqual(
    list.map((p) => p.missing[1]),
    [0, 0]
  );
  // Doing it again adds nothing.
  await people.place(userId, 1, SUNDAY);
  assert.equal((await people.overview(userId, SUNDAY)).kept.length, 4);

  // Hours that run over a kept evening still leave it alone.
  await new HoursService().save(
    userId,
    {
      ...DEFAULT_HOURS,
      overrides: {
        '2027-01-12': [{ start: '18:00', end: '23:30', name: null }],
      },
    },
    SUNDAY
  );
  const id = await addTask(userId, 'Big one', 60 * 60);
  await new PlanService().planNow(userId, SUNDAY, []);
  const blocks = await dbClient.block.findMany({ where: { taskId: id } });
  assert.ok(blocks.length);
  for (const b of blocks) {
    for (const k of kept) {
      assert.ok(b.end.getTime() <= k.start || b.start.getTime() >= k.end);
    }
  }
});

test('a week with too few free days shares one', async () => {
  const userId = await makeUser();
  await week(userId);
  for (const day of [12, 14, 17]) {
    await new HoursService().setDay(userId, `2027-01-${day}`, 'long', SUNDAY);
  }
  for (const name of ['Partner', 'Friends']) {
    await people.create(userId, { name, sessionMin: 180 }, SUNDAY);
  }
  await people.place(userId, 1, SUNDAY);
  const { kept } = await people.overview(userId, SUNDAY);
  assert.deepEqual(
    kept.map((k) => `${k.name} ${text(k.start)}`),
    ['Partner Sat 14:00', 'Friends Sat 18:00']
  );
});

test('kept time moves within its week and no further', async () => {
  const userId = await makeUser();
  const p = await people.create(userId, { name: 'Partner' });
  await people.keep(userId, p.id, { at: '2027-01-12T19:30', minutes: 120 });
  const [{ id }] = await dbClient.personTime.findMany({
    where: { personId: p.id },
  });
  await assert.rejects(
    people.move(userId, id, { at: '2027-01-18T19:30', minutes: 120 }),
    /same week/
  );
  await people.move(userId, id, { at: '2027-01-14T19:00', minutes: 90 });
  const moved = await dbClient.personTime.findUniqueOrThrow({ where: { id } });
  assert.equal(moved.start.getTime(), at('2027-01-14T19:00'));
  assert.equal(moved.end.getTime(), at('2027-01-14T20:30'));
  // Places to move it to are in that week too, and not on top of itself.
  const slots = await people.slots(userId, p.id, id, SUNDAY);
  assert.ok(slots.length);
  assert.ok(
    slots.every(
      (s) =>
        s.start >= at('2027-01-11T00:00') && s.end <= at('2027-01-18T00:00')
    )
  );
});

test('a calendar event with their name counts, and one without it clashes', async () => {
  const userId = await makeUser();
  const p = await people.create(
    userId,
    { name: 'Sam', weeks: 3 },
    at('2026-11-01T09:00')
  );
  const now = at('2027-01-10T17:00');
  assert.ok((await people.overview(userId, now)).people[0].overdue);

  const account = await dbClient.calendarAccount.create({
    data: {
      userId,
      provider: 'Icloud',
      externalId: 'x',
      address: 'x',
      secret: 'x',
      calendars: { create: { externalId: 'c', name: 'Home' } },
    },
    include: { calendars: true },
  });
  const event = (title: string, from: string, to: string) =>
    dbClient.calendarEvent.create({
      data: {
        calendarId: account.calendars[0].id,
        uid: title,
        title,
        start: new Date(at(from)),
        end: new Date(at(to)),
      },
    });
  await event('Coffee with Sam', '2027-01-05T09:00', '2027-01-05T10:00');
  const [sam] = (await people.overview(userId, now)).people;
  assert.equal(sam.lastAt, at('2027-01-05T09:00'));
  assert.ok(!sam.overdue);

  await people.keep(userId, p.id, { at: '2027-01-12T19:30', minutes: 120 });
  await event('Dinner, Sam', '2027-01-12T19:30', '2027-01-12T21:00');
  assert.equal((await people.overview(userId, now)).kept[0].clash, null);
  await event('Launch review', '2027-01-12T20:00', '2027-01-12T21:00');
  assert.equal(
    (await people.overview(userId, now)).kept[0].clash,
    'Launch review'
  );
});

test('over the API: people are private to their user', async () => {
  const [mine, theirs] = [await makeUser(), await makeUser()];
  const me = await signIn(mine);
  const them = await signIn(theirs);
  const made = await api.call('POST', '/people', {
    headers: me,
    body: { name: ' Alex ', times: 2, sessionMin: 90 },
  });
  assert.equal(made.status, 200);
  const [alex] = made.body.data.people;
  assert.equal(alex.name, 'Alex');

  for (const [method, path, body] of [
    ['PATCH', `/people/${alex.id}`, { name: 'x' }],
    ['DELETE', `/people/${alex.id}`],
    ['POST', `/people/${alex.id}/seen`],
    [
      'POST',
      `/people/${alex.id}/times`,
      { at: '2027-01-12T19:30', minutes: 60 },
    ],
    ['GET', `/people/${alex.id}/slots`],
  ] as const) {
    const res = await api.call(method, path, { headers: them, body });
    assert.equal(res.status, 404, `${method} ${path}`);
  }

  const seen = await api.call('POST', `/people/${alex.id}/seen`, {
    headers: me,
  });
  assert.equal(seen.body.data.people[0].missing[0], 1);
  assert.deepEqual(seen.body.data.kept, []);
  const bad = await api.call('POST', `/people/${alex.id}/times`, {
    headers: me,
    body: { at: 'soon', minutes: 60 },
  });
  assert.equal(bad.status, 400);
  const day = await api.call('PUT', '/hours/days/2099-01-05', {
    headers: me,
    body: { type: 'long' },
  });
  assert.equal(day.body.data.hours.days['2099-01-05'], 'long');
  const wrong = await api.call('PUT', '/hours/days/2099-01-05', {
    headers: me,
    body: { type: 'huge' },
  });
  assert.equal(wrong.status, 400);
});
