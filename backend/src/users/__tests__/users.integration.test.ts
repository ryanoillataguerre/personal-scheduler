import { after, afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { addTask, cleanUp, makeUser, ZONE } from '../../__tests__/helpers.js';
import { DEFAULT_HOURS } from '../../hours/hours.js';
import dbClient from '../../utils/prisma.js';
import UsersService from '../service.js';

const users = new UsersService();
const before = process.env.OWNER_EMAIL;

afterEach(() => {
  if (before === undefined) delete process.env.OWNER_EMAIL;
  else process.env.OWNER_EMAIL = before;
  UsersService.forgetOwner();
});
after(cleanUp);

test('a new user starts with settings and the default hours', async () => {
  const userId = await makeUser();
  const row = await dbClient.userSettings.findUniqueOrThrow({
    where: { userId },
  });
  assert.deepEqual(
    [row.zone, row.graceMin, row.horizonDays, row.busyCalendars, row.plan],
    [ZONE, 15, 14, ['primary'], null]
  );
  assert.deepEqual(row.hours, DEFAULT_HOURS);
});

test('the owner is the user with the OWNER_EMAIL address, whoever came first', async () => {
  const email = `Owner-${randomUUID()}@Example.com`;
  const earlier = await makeUser();
  const owner = await makeUser(undefined, email);
  process.env.OWNER_EMAIL = ` ${email} `; // case and stray spaces do not matter
  UsersService.forgetOwner();

  assert.equal(await users.ensureOwner(), owner);
  assert.equal(await users.ownerId(), owner);
  assert.equal(await users.isOwner(owner), true);
  assert.equal(await users.isOwner(earlier), false);
});

test('the background planner visits only users with something to plan', async () => {
  const idle = await makeUser();
  const busy = await makeUser();
  await addTask(busy, 'Something', 30);
  const ids = await users.idsWithWork();
  assert.ok(ids.includes(busy));
  assert.ok(!ids.includes(idle));
});
