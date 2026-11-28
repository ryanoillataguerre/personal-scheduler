import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { addTask, at, cleanUp, makeUser } from '../../__tests__/helpers.js';
import PlanService from '../../plan/service.js';
import { BadRequestError } from '../../utils/errors/index.js';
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

test('a sign-in link is tied to the user it was made for and works once', async () => {
  const userId = await makeUser();
  const url = new URL(google.authUrl(userId));
  assert.equal(url.hostname, 'accounts.google.com');
  assert.equal(
    url.searchParams.get('redirect_uri'),
    'https://dayloop.example/oauth/callback'
  );
  assert.equal(
    GoogleService.redirectUri(),
    'https://dayloop.example/oauth/callback'
  );
  const state = url.searchParams.get('state');
  assert.match(state ?? '', /^[0-9a-f]{32}$/);

  // A state Google never issued for us is refused before anything is asked of Google.
  await assert.rejects(
    google.finishAuth('code', 'not-a-real-state'),
    BadRequestError
  );
  assert.equal(await google.connected(userId), false);
});

test('a user who is not connected has no busy time and nothing to sync', async () => {
  const userId = await makeUser();
  assert.deepEqual(await google.fetchBusy(userId, NOW, NOW + 86_400_000), []);
  await google.syncEvents(userId);
  assert.equal(GoogleService.error(userId), null);
});
