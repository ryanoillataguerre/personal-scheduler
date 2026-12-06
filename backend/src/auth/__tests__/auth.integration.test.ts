import { after, afterEach, before as beforeAll, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  addTask,
  cleanUp,
  FakeOAuth,
  makeUser,
  track,
} from '../../__tests__/helpers.js';
import CalendarService from '../../calendar/service.js';
import PlanService from '../../plan/service.js';
import UsersService from '../../users/service.js';
import {
  BadRequestError,
  ForbiddenError,
  NotInvitedError,
  WrongProviderError,
} from '../../utils/errors/index.js';
import dbClient from '../../utils/prisma.js';
import AuthService, { hashToken, SESSION_MS, TOUCH_MS } from '../service.js';

// Sign-in, with a fake in place of Google.
const before = process.env.OWNER_EMAIL;
const invited: string[] = [];
const address = (who: string) => `${who}-${randomUUID()}@example.com`;
const invite = async (email: string) => {
  invited.push(email);
  return dbClient.invite.create({ data: { email } });
};
const setOwner = (email: string) => {
  process.env.OWNER_EMAIL = email;
  UsersService.forgetOwner();
};

beforeAll(() => {
  // So that a stored calendar connection counts as connected.
  process.env.GOOGLE_CLIENT_ID = 'test-client-id';
  process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret';
  process.env.MICROSOFT_CLIENT_ID = 'test-ms-client-id';
  process.env.MICROSOFT_CLIENT_SECRET = 'test-ms-client-secret';
});
afterEach(() => {
  if (before === undefined) delete process.env.OWNER_EMAIL;
  else process.env.OWNER_EMAIL = before;
  UsersService.forgetOwner();
});
after(async () => {
  await dbClient.invite.deleteMany({ where: { email: { in: invited } } });
  await cleanUp();
});

const T0 = Date.parse('2026-12-01T10:00:00Z');

test('an invited address gets an account with default settings, once', async () => {
  const google = new FakeOAuth();
  const auth = new AuthService(dbClient, google);
  const email = address('friend');
  await invite(email);
  google.person('code-1', { email, name: 'Sam Friend' });

  const first = await auth.signIn('code-1', { userAgent: 'Phone' }, T0);
  track(first.userId);
  const user = await dbClient.user.findUniqueOrThrow({
    where: { id: first.userId },
    include: { settings: true, sessions: true },
  });
  assert.deepEqual(
    [user.email, user.displayName, user.googleSub, user.calendarSync],
    [email, 'Sam Friend', `sub-${email}`, true]
  );
  assert.ok(user.settings, 'a new account has settings and hours');
  assert.equal(user.settings.zoneConfirmed, false);
  assert.equal(first.expiresAt, T0 + SESSION_MS);
  // Only the hash of the token is stored.
  assert.deepEqual(
    user.sessions.map((s) => [s.tokenHash, s.userAgent]),
    [[hashToken(first.token), 'Phone']]
  );
  assert.notEqual(first.token, hashToken(first.token));
  const accepted = await dbClient.invite.findUniqueOrThrow({
    where: { email },
  });
  assert.ok(accepted.acceptedAt);

  // The calendar came with it.
  assert.deepEqual([first.calendarConnected, first.reconsent], [true, false]);
  const account = await dbClient.calendarAccount.findUniqueOrThrow({
    where: { userId: user.id },
  });
  assert.deepEqual(account.tokens, {
    access_token: 'access-code-1',
    refresh_token: 'refresh-code-1',
    scope: (account.tokens as { scope: string }).scope,
  });

  // Signing in again is the same account, found by Google's id even if the
  // address at Google has changed since.
  google.person('code-2', {
    email: address('renamed'),
    id: `sub-${email}`,
    refresh: false,
  });
  const again = await auth.signIn('code-2', {}, T0);
  assert.equal(again.userId, first.userId);
  assert.notEqual(again.token, first.token);
  assert.equal(await dbClient.session.count({ where: { userId: user.id } }), 2);
  // Google sent no refresh token this time. The one from before is kept.
  const merged = await dbClient.calendarAccount.findUniqueOrThrow({
    where: { userId: user.id },
  });
  assert.deepEqual(
    [
      (merged.tokens as { access_token: string }).access_token,
      (merged.tokens as { refresh_token: string }).refresh_token,
    ],
    ['access-code-2', 'refresh-code-1']
  );
  assert.deepEqual([again.calendarConnected, again.reconsent], [true, false]);
  assert.deepEqual(google.revoked, []);
});

test('an address that is not on the list gets nothing, and the grant is handed back', async () => {
  const google = new FakeOAuth();
  const auth = new AuthService(dbClient, google);
  const email = address('stranger');
  google.person('code', { email });

  await assert.rejects(
    auth.signIn('code'),
    (e: Error) =>
      e instanceof NotInvitedError &&
      e.code === 403 &&
      e.name === 'NotInvited' &&
      (e.details as { email: string }).email === email
  );
  assert.equal(await dbClient.user.count({ where: { email } }), 0);
  assert.equal(
    await dbClient.user.count({ where: { googleSub: `sub-${email}` } }),
    0
  );
  assert.deepEqual(google.revoked, ['access-code']);
});

test('an address Google has not verified is refused, invited or not', async () => {
  const google = new FakeOAuth();
  const auth = new AuthService(dbClient, google);
  const email = address('unverified');
  await invite(email);
  google.person('code', { email, verified: false });

  await assert.rejects(
    auth.signIn('code'),
    (e: Error) =>
      e instanceof ForbiddenError &&
      !(e instanceof NotInvitedError) &&
      !e.message.includes(email) // the address is not echoed back
  );
  assert.equal(await dbClient.user.count({ where: { email } }), 0);
  assert.deepEqual(google.revoked, ['access-code']);
  const still = await dbClient.invite.findUniqueOrThrow({ where: { email } });
  assert.equal(still.acceptedAt, null);
});

test('a code Google does not accept is a plain failure', async () => {
  const auth = new AuthService(dbClient, new FakeOAuth());
  await assert.rejects(
    auth.signIn('made-up'),
    (e: Error) =>
      e instanceof BadRequestError &&
      e.message === 'Sign-in did not work. Try again.'
  );
});

test('the owner claims the data from before there was sign-in', async () => {
  const google = new FakeOAuth();
  const auth = new AuthService(dbClient, google);
  const email = address('owner');
  // The owner's row as it is at cutover: an address, data, and no Google id.
  const owner = await makeUser(undefined, email);
  const taskId = await addTask(owner, 'From before', 60);
  await dbClient.calendarAccount.create({
    data: {
      userId: owner,
      tokens: { refresh_token: 'old-refresh' },
      calendarId: 'cal-owner',
    },
  });
  setOwner(email);
  google.person('code', { email, name: 'Ryan', refresh: false });

  const result = await auth.signIn('code');

  assert.equal(result.userId, owner);
  const user = await dbClient.user.findUniqueOrThrow({ where: { id: owner } });
  assert.deepEqual(
    [user.googleSub, user.displayName],
    [`sub-${email}`, 'Ryan']
  );
  const task = await dbClient.task.findUniqueOrThrow({ where: { id: taskId } });
  assert.equal(task.userId, owner);
  // Their calendar connection carries over, with the calendar Dayloop made.
  const account = await dbClient.calendarAccount.findUniqueOrThrow({
    where: { userId: owner },
  });
  assert.deepEqual(
    [
      (account.tokens as { refresh_token: string }).refresh_token,
      account.calendarId,
    ],
    ['old-refresh', 'cal-owner']
  );
  assert.equal(result.calendarConnected, true);
  assert.equal(await new UsersService().isOwner(owner), true);

  // Nobody else can take an account that already has a Google id.
  google.person('thief', { email, id: 'someone-else' });
  await assert.rejects(auth.signIn('thief'), NotInvitedError);
});

test('the owner needs no invite, and becomes the owner on first sign-in', async () => {
  // On a transaction that is rolled back, with every other user out of the
  // way: a new database, where nobody is the owner yet.
  const email = address('owner');
  setOwner(email);
  class RolledBack extends Error {}
  await assert.rejects(
    dbClient.$transaction(async (tx) => {
      await tx.user.deleteMany({});
      const google = new FakeOAuth();
      const auth = new AuthService(tx, google);
      const users = new UsersService(tx);
      assert.equal(await users.ownerId(), null);
      google.person('code', { email });

      const { userId } = await auth.signIn('code');

      assert.equal(await users.ownerId(), userId);
      assert.equal(await users.isOwner(userId), true);
      const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
      assert.equal(user.email, email);
      throw new RolledBack();
    }),
    RolledBack
  );
});

test('signing in again from the same browser ends the session it had', async () => {
  const google = new FakeOAuth();
  const auth = new AuthService(dbClient, google);
  const email = address('twice');
  await invite(email);
  google.person('code', { email });
  const first = await auth.signIn('code');
  track(first.userId);
  const elsewhere = await auth.signIn('code');

  const second = await auth.signIn('code', { replaces: first.token });

  assert.equal(await auth.resolve(first.token), null);
  assert.ok(await auth.resolve(second.token));
  assert.ok(await auth.resolve(elsewhere.token)); // another browser stays signed in
});

test('without the calendar boxes ticked, sign-in still works and nothing is stored', async () => {
  const google = new FakeOAuth();
  const auth = new AuthService(dbClient, google);
  const email = address('unticked');
  await invite(email);
  google.person('code', { email, calendar: false });

  const result = await auth.signIn('code');
  track(result.userId);

  assert.deepEqual(
    [result.calendarConnected, result.reconsent],
    [false, false]
  );
  assert.equal(await new CalendarService().connected(result.userId), false);
  assert.ok(await auth.resolve(result.token));
});

test('with no refresh token to store, the person is sent through consent once more', async () => {
  const google = new FakeOAuth();
  const auth = new AuthService(dbClient, google);
  const email = address('norefresh');
  await invite(email);
  google.person('first', { email, refresh: false });
  google.person('second', { email, refresh: true });

  const first = await auth.signIn('first');
  track(first.userId);
  assert.deepEqual([first.calendarConnected, first.reconsent], [false, true]);
  assert.equal(await new CalendarService().connected(first.userId), false);

  const second = await auth.signIn('second');
  assert.deepEqual([second.calendarConnected, second.reconsent], [true, false]);
  assert.equal(await new CalendarService().connected(first.userId), true);
});

test('a disconnected calendar stays disconnected until Connect', async () => {
  const google = new FakeOAuth();
  const auth = new AuthService(dbClient, google);
  const email = address('disconnect');
  await invite(email);
  google.person('code', { email });
  const { userId } = await auth.signIn('code');
  track(userId);
  const calendar = new CalendarService();
  assert.equal(await calendar.connected(userId), true);

  await calendar.disconnect(userId);
  assert.equal(await calendar.connected(userId), false);
  // The account and its sessions are still there.
  assert.equal(await dbClient.session.count({ where: { userId } }), 1);

  // An ordinary sign-in does not quietly connect it again...
  const plain = await auth.signIn('code');
  assert.deepEqual([plain.calendarConnected, plain.reconsent], [false, false]);
  assert.equal(await calendar.connected(userId), false);

  // ...and Connect without the calendar boxes ticked changes nothing...
  google.person('unticked', { email, calendar: false });
  await auth.signIn('unticked', { connect: true });
  const user = () => dbClient.user.findUniqueOrThrow({ where: { id: userId } });
  assert.equal((await user()).calendarSync, false);

  // ...but Connect with them does.
  const connect = await auth.signIn('code', { connect: true });
  assert.equal(connect.calendarConnected, true);
  assert.equal(await calendar.connected(userId), true);
  assert.equal((await user()).calendarSync, true);
});

test('a session is good until it ends, and is marked as seen at most once an hour', async () => {
  const auth = new AuthService();
  const userId = await makeUser();
  const { token, expiresAt } = await auth.createSession(userId, 'Laptop', T0);
  const row = () =>
    dbClient.session.findUniqueOrThrow({
      where: { tokenHash: hashToken(token) },
    });
  const { id } = await row();

  assert.equal(await auth.resolve('not-a-token', T0), null);
  assert.deepEqual(await auth.resolve(token, T0), { userId, sessionId: id });

  // Used again within the hour: nothing is written.
  await auth.resolve(token, T0 + TOUCH_MS - 1);
  assert.deepEqual(
    [(await row()).lastSeenAt.getTime(), (await row()).expiresAt.getTime()],
    [T0, expiresAt]
  );

  // Used after an hour: seen now, and good for the full time again.
  const later = T0 + TOUCH_MS;
  await auth.resolve(token, later);
  assert.deepEqual(
    [(await row()).lastSeenAt.getTime(), (await row()).expiresAt.getTime()],
    [later, later + SESSION_MS]
  );

  // Left alone for the full time, it ends, and is not brought back by asking.
  assert.equal(await auth.resolve(token, later + SESSION_MS), null);
  assert.equal((await row()).lastSeenAt.getTime(), later);
  assert.ok(await auth.resolve(token, later + SESSION_MS - 1));
});

test('signing out ends one session; signing out everywhere ends them all', async () => {
  const auth = new AuthService();
  const mine = await makeUser();
  const theirs = await makeUser();
  const phone = await auth.createSession(mine, 'Phone', T0);
  const laptop = await auth.createSession(mine, 'Laptop', T0 + 1000);
  const other = await auth.createSession(theirs, 'Other', T0);
  const phoneId = (await auth.resolve(phone.token, T0))!.sessionId;

  assert.deepEqual(
    (await auth.sessions(mine, phoneId, T0)).map((s) => [
      s.userAgent,
      s.current,
    ]),
    [
      ['Laptop', false],
      ['Phone', true],
    ]
  );

  // Someone else cannot end my session by its id.
  await auth.signOut(theirs, phoneId);
  assert.ok(await auth.resolve(phone.token, T0));

  await auth.signOut(mine, phoneId);
  assert.equal(await auth.resolve(phone.token, T0), null);
  assert.ok(await auth.resolve(laptop.token, T0));

  await auth.createSession(mine, 'Tablet', T0);
  await auth.signOutAll(mine);
  assert.equal(await auth.resolve(laptop.token, T0), null);
  assert.deepEqual(await auth.sessions(mine, undefined, T0), []);
  assert.ok(await auth.resolve(other.token, T0));
});

test('sessions that have ended are cleared out', async () => {
  const auth = new AuthService();
  const userId = await makeUser();
  const old = await auth.createSession(userId, 'Old', T0 - SESSION_MS);
  const live = await auth.createSession(userId, 'Live', T0);

  assert.ok((await auth.deleteExpired(T0)) >= 1);

  assert.equal(
    await dbClient.session.count({
      where: { tokenHash: hashToken(old.token) },
    }),
    0
  );
  assert.ok(await auth.resolve(live.token, T0));
});

test('a sign-in starts with a random state and the Google page to go to', () => {
  const auth = new AuthService(dbClient, new FakeOAuth());
  const a = auth.start(false);
  const b = auth.start(true);
  assert.match(a.state, /^[0-9a-f]{32}$/);
  assert.notEqual(a.state, b.state);
  assert.equal(
    a.url,
    `https://accounts.google.test/auth?state=${a.state}&consent=false`
  );
  assert.match(b.url, /consent=true$/);
});

// Microsoft. Its id is "tenant id:object id", and it is kept in microsoftId.

/** A Google and a Microsoft that are both fakes, and the service using them. */
const twoFakes = () => {
  const google = new FakeOAuth('google');
  const microsoft = new FakeOAuth('microsoft');
  return {
    google,
    microsoft,
    auth: new AuthService(dbClient, google, microsoft),
  };
};

test('an invited address signs in with Microsoft, and its calendar is at Microsoft', async () => {
  const { microsoft, auth } = twoFakes();
  const email = address('outlook');
  await invite(email);
  microsoft.person('ms-1', { email, id: 'tenant:object-1', name: 'Out Look' });

  const first = await auth.signIn('ms-1', { provider: 'microsoft' }, T0);
  track(first.userId);
  const user = await dbClient.user.findUniqueOrThrow({
    where: { id: first.userId },
  });
  assert.deepEqual(
    [user.email, user.displayName, user.microsoftId, user.googleSub],
    [email, 'Out Look', 'tenant:object-1', null]
  );
  assert.deepEqual([first.calendarConnected, first.reconsent], [true, false]);
  const calendar = new CalendarService();
  assert.equal(await calendar.provider(user.id), 'microsoft');
  assert.equal(await calendar.connected(user.id), true);
  assert.deepEqual(await calendar.grant(user.id), {
    provider: 'microsoft',
    token: 'refresh-ms-1',
  });

  // Again, by Microsoft's id, whatever the address says now.
  microsoft.person('ms-2', { email: address('moved'), id: 'tenant:object-1' });
  const again = await auth.signIn('ms-2', { provider: 'microsoft' }, T0);
  assert.equal(again.userId, first.userId);
  assert.deepEqual(microsoft.revoked, []);
});

test('an address has one way in: the other provider is turned away and told which', async () => {
  const { google, microsoft, auth } = twoFakes();
  const viaGoogle = address('via-google');
  const viaMicrosoft = address('via-microsoft');
  await invite(viaGoogle);
  await invite(viaMicrosoft);
  google.person('g', { email: viaGoogle });
  microsoft.person('m', { email: viaMicrosoft, id: 'tenant:m' });
  track((await auth.signIn('g')).userId);
  track((await auth.signIn('m', { provider: 'microsoft' })).userId);

  // The same people, through the other door.
  microsoft.person('m-for-g', { email: viaGoogle, id: 'tenant:other' });
  google.person('g-for-m', { email: viaMicrosoft });
  await assert.rejects(
    auth.signIn('m-for-g', { provider: 'microsoft' }),
    (e: Error) =>
      e instanceof WrongProviderError &&
      e.code === 403 &&
      e.name === 'WrongProvider' &&
      (e.details as { provider: string }).provider === 'google'
  );
  await assert.rejects(
    auth.signIn('g-for-m'),
    (e: Error) =>
      e instanceof WrongProviderError &&
      (e.details as { provider: string }).provider === 'microsoft'
  );
  // Neither account changed, and each grant was handed back where it came from.
  const a = await dbClient.user.findUniqueOrThrow({
    where: { email: viaGoogle },
  });
  const b = await dbClient.user.findUniqueOrThrow({
    where: { email: viaMicrosoft },
  });
  assert.deepEqual([a.googleSub, a.microsoftId], [`sub-${viaGoogle}`, null]);
  assert.deepEqual([b.googleSub, b.microsoftId], [null, 'tenant:m']);
  assert.deepEqual(microsoft.revoked, ['access-m-for-g']);
  assert.deepEqual(google.revoked, ['access-g-for-m']);
});

test('data from before there was sign-in can be claimed with Microsoft, leaving its Google calendar behind', async () => {
  const { google, microsoft, auth } = twoFakes();
  const email = address('legacy');
  // An owner's row as it is at cutover, on a server with Microsoft only:
  // data, and the Google calendar it was connected to then.
  const legacy = await makeUser(undefined, email);
  await addTask(legacy, 'From before', 60);
  await new PlanService().planNow(legacy, T0, []);
  await dbClient.block.updateMany({
    where: { userId: legacy },
    data: { eventId: 'google-event', synced: true },
  });
  await dbClient.pendingEventDelete.create({
    data: { userId: legacy, eventId: 'google-old' },
  });
  await dbClient.calendarAccount.create({
    data: {
      userId: legacy,
      tokens: { refresh_token: 'google-refresh' },
      calendarId: 'google-cal',
    },
  });
  microsoft.person('m', { email, id: 'tenant:legacy' });

  const result = await auth.signIn('m', { provider: 'microsoft' });

  assert.equal(result.userId, legacy);
  const user = await dbClient.user.findUniqueOrThrow({ where: { id: legacy } });
  assert.deepEqual([user.googleSub, user.microsoftId], [null, 'tenant:legacy']);
  // The Google access is gone, Microsoft's is in its place, and every block
  // will be written afresh to Outlook.
  const account = await dbClient.calendarAccount.findUniqueOrThrow({
    where: { userId: legacy },
  });
  assert.equal(
    (account.tokens as { refresh_token: string }).refresh_token,
    'refresh-m'
  );
  assert.equal(account.calendarId, null);
  const blocks = await dbClient.block.findMany({ where: { userId: legacy } });
  assert.ok(blocks.length > 0);
  assert.ok(blocks.every((b) => b.eventId === null && !b.synced));
  assert.equal(
    await dbClient.pendingEventDelete.count({ where: { userId: legacy } }),
    0
  );
  assert.equal(await new CalendarService().provider(legacy), 'microsoft');

  // Taken now: Google cannot claim it as well.
  google.person('g', { email });
  await assert.rejects(
    auth.signIn('g'),
    (e: Error) =>
      e instanceof WrongProviderError &&
      (e.details as { provider: string }).provider === 'microsoft'
  );
});

test('a Microsoft address that is not verified is refused, before anything else is said', async () => {
  const { google, microsoft, auth } = twoFakes();
  const email = address('unverified-ms');
  await invite(email);
  // Even for an address that already signs in with Google: an unverified
  // claim to it learns nothing about it.
  google.person('g', { email });
  track((await auth.signIn('g')).userId);
  microsoft.person('m', { email, id: 'tenant:x', verified: false });

  await assert.rejects(
    auth.signIn('m', { provider: 'microsoft' }),
    (e: Error) =>
      e instanceof ForbiddenError &&
      !(e instanceof WrongProviderError) &&
      e.message === 'Sign-in did not work with this Microsoft account.'
  );
  assert.equal(
    await dbClient.user.count({ where: { microsoftId: 'tenant:x' } }),
    0
  );
  assert.deepEqual(microsoft.revoked, ['access-m']);
});

test('a Microsoft address not on the list gets nothing', async () => {
  const { microsoft, auth } = twoFakes();
  const email = address('ms-stranger');
  microsoft.person('m', { email, id: 'tenant:stranger' });
  await assert.rejects(
    auth.signIn('m', { provider: 'microsoft' }),
    NotInvitedError
  );
  assert.equal(
    await dbClient.user.count({ where: { microsoftId: 'tenant:stranger' } }),
    0
  );
});

test('a sign-in starts at the provider it names', () => {
  const { auth } = twoFakes();
  const { url, state } = auth.start(false, 'microsoft');
  assert.equal(
    url,
    `https://accounts.microsoft.test/auth?state=${state}&consent=false`
  );
});
