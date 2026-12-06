import { after, afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  addTask,
  cleanUp,
  FakeOAuth,
  makeUser,
  ZONE,
} from '../../__tests__/helpers.js';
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

test('an owner from before there was sign-in takes the OWNER_EMAIL address', async () => {
  // Run on a transaction that is rolled back, with every other user out of
  // the way, so this user is the earliest one, as at cutover.
  const email = `owner-${randomUUID()}@example.com`;
  process.env.OWNER_EMAIL = email;
  class RolledBack extends Error {}
  await assert.rejects(
    dbClient.$transaction(async (tx) => {
      await tx.user.deleteMany({});
      const inTx = new UsersService(tx);
      // A new database has no owner, and looking for one does not make one.
      assert.equal(await inTx.ensureOwner(), null);
      assert.equal(await tx.user.count(), 0);

      const legacy = await inTx.create({ zone: ZONE });
      assert.equal(legacy.email, null);
      assert.equal(await inTx.ensureOwner(), legacy.id);
      const claimed = await tx.user.findUniqueOrThrow({
        where: { id: legacy.id },
      });
      assert.equal(claimed.email, email);
      assert.equal(claimed.googleSub, null); // attached when they sign in

      // An old or mistyped address is replaced too, once OWNER_EMAIL is right.
      const corrected = `owner-${randomUUID()}@example.com`;
      process.env.OWNER_EMAIL = corrected;
      assert.equal(await inTx.ensureOwner(), legacy.id);
      assert.equal(
        (await tx.user.findUniqueOrThrow({ where: { id: legacy.id } })).email,
        corrected
      );

      // But an account that has signed in keeps its address, whatever
      // OWNER_EMAIL says: it belongs to its Google id.
      await tx.user.update({
        where: { id: legacy.id },
        data: { googleSub: 'sub-legacy' },
      });
      process.env.OWNER_EMAIL = `other-${randomUUID()}@example.com`;
      assert.equal(await inTx.ensureOwner(), legacy.id);
      assert.equal(
        (await tx.user.findUniqueOrThrow({ where: { id: legacy.id } })).email,
        corrected
      );
      throw new RolledBack();
    }),
    RolledBack
  );
});

test('with no owner yet, nobody is the owner, and that is looked up again', async () => {
  const email = `owner-${randomUUID()}@example.com`;
  const someone = await makeUser();
  class RolledBack extends Error {}
  await assert.rejects(
    dbClient.$transaction(async (tx) => {
      await tx.user.deleteMany({});
      const inTx = new UsersService(tx);
      UsersService.forgetOwner();
      assert.equal(await inTx.ownerId(), null);
      assert.equal(await inTx.isOwner(someone), false);
      const owner = await inTx.create({ email, zone: ZONE });
      assert.equal(await inTx.ownerId(), owner.id);
      throw new RolledBack();
    }),
    RolledBack
  );
});

test('the background planner visits only users with something to plan', async () => {
  const idle = await makeUser();
  const busy = await makeUser();
  await addTask(busy, 'Something', 30);
  const ids = await users.idsWithWork();
  assert.ok(ids.includes(busy));
  assert.ok(!ids.includes(idle));
});

test('deleting an account hands its grant back to the provider it came from', async () => {
  const google = new FakeOAuth('google');
  const microsoft = new FakeOAuth('microsoft');
  const service = new UsersService(dbClient, google, microsoft);
  // Made first, so that on an empty database this one is the owner, whose
  // account cannot be deleted, and not one of the two below.
  await makeUser();
  const viaGoogle = await makeUser();
  const viaMicrosoft = await makeUser();
  await dbClient.user.update({
    where: { id: viaMicrosoft },
    data: { microsoftId: `tenant:${viaMicrosoft}` },
  });
  for (const userId of [viaGoogle, viaMicrosoft]) {
    await dbClient.calendarAccount.create({
      data: { userId, tokens: { refresh_token: `r-${userId}` } },
    });
  }

  await service.remove(viaMicrosoft);
  await service.remove(viaGoogle);

  assert.deepEqual(microsoft.revoked, [`r-${viaMicrosoft}`]);
  assert.deepEqual(google.revoked, [`r-${viaGoogle}`]);
  assert.equal(
    await dbClient.user.count({
      where: { id: { in: [viaGoogle, viaMicrosoft] } },
    }),
    0
  );
});
