import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { addTask, at, cleanUp, makeUser } from '../../__tests__/helpers.js';
import PlanService from '../../plan/service.js';
import dbClient from '../../utils/prisma.js';
import GoogleService from '../service.js';

// Nothing here talks to Google. These tests cover what Dayloop keeps for each
// user: whether they are connected, and what disconnecting forgets.
const google = new GoogleService();
const NOW = at('2026-12-07T08:00');

before(() => {
  process.env.GOOGLE_CLIENT_ID = 'test-client-id';
  process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret';
  process.env.BASE_URL = 'https://dayloop.example';
});
after(cleanUp);

const connect = (userId: string) =>
  dbClient.googleAccount.create({
    data: {
      userId,
      tokens: { refresh_token: `r-${userId}` },
      calendarId: `cal-${userId}`,
    },
  });

test("disconnecting forgets only that user's Google sign-in and events", async () => {
  const mine = await makeUser();
  const theirs = await makeUser();
  const plan = new PlanService();
  for (const userId of [mine, theirs]) {
    await connect(userId);
    await addTask(userId, 'Task', 60);
    await plan.planNow(userId, NOW, []);
    await dbClient.block.updateMany({
      where: { userId },
      data: { eventId: `evt-${userId}`, synced: true },
    });
    await dbClient.pendingEventDelete.create({
      data: { userId, eventId: `old-${userId}` },
    });
  }
  assert.deepEqual(
    [await google.connected(mine), await google.connected(theirs)],
    [true, true]
  );

  await google.disconnect(mine);

  assert.deepEqual(
    [await google.connected(mine), await google.connected(theirs)],
    [false, true]
  );
  const block = (userId: string) =>
    dbClient.block.findFirstOrThrow({ where: { userId } });
  assert.deepEqual(
    [(await block(mine)).eventId, (await block(mine)).synced],
    [null, false]
  );
  assert.deepEqual(
    [(await block(theirs)).eventId, (await block(theirs)).synced],
    [`evt-${theirs}`, true]
  );
  assert.equal(
    await dbClient.pendingEventDelete.count({ where: { userId: mine } }),
    0
  );
  assert.equal(
    await dbClient.pendingEventDelete.count({ where: { userId: theirs } }),
    1
  );
  const account = await dbClient.googleAccount.findUniqueOrThrow({
    where: { userId: theirs },
  });
  assert.equal(account.calendarId, `cal-${theirs}`);
});

test('disconnecting keeps the account and turns calendar use off', async () => {
  const userId = await makeUser();
  await connect(userId);
  const user = () => dbClient.user.findUniqueOrThrow({ where: { id: userId } });
  assert.equal((await user()).calendarSync, true);

  await google.disconnect(userId);

  assert.equal((await user()).calendarSync, false);
  assert.equal(await google.connected(userId), false);
  assert.equal(await google.revocableToken(userId), null);
});

test('tokens are merged into what is stored, and nothing is stored without a refresh token', async () => {
  const userId = await makeUser();
  // An access token alone would stop working within the hour.
  assert.equal(await google.saveTokens(userId, { access_token: 'a1' }), false);
  assert.equal(await google.connected(userId), false);

  assert.equal(
    await google.saveTokens(userId, {
      access_token: 'a2',
      refresh_token: 'r1',
      id_token: 'who-signed-in',
    }),
    true
  );
  assert.equal(await google.saveTokens(userId, { access_token: 'a3' }), true);
  const account = await dbClient.googleAccount.findUniqueOrThrow({
    where: { userId },
  });
  // The newest access token, the refresh token from before, no ID token.
  assert.deepEqual(account.tokens, { access_token: 'a3', refresh_token: 'r1' });
  assert.equal(await google.revocableToken(userId), 'r1');
  assert.equal(
    GoogleService.redirectUri(),
    'https://dayloop.example/oauth/callback'
  );
});

test('a user who is not connected has no busy time and nothing to sync', async () => {
  const userId = await makeUser();
  assert.deepEqual(await google.fetchBusy(userId, NOW, NOW + 86_400_000), []);
  await google.syncEvents(userId);
  assert.equal(GoogleService.error(userId), null);
});
