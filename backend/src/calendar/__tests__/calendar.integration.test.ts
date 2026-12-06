import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { redirectUri, type Tokens } from '../../auth/oauth.js';
import { addTask, at, cleanUp, makeUser } from '../../__tests__/helpers.js';
import PlanService from '../../plan/service.js';
import type { Interval } from '../../scheduler/scheduler.js';
import dbClient from '../../utils/prisma.js';
import CalendarService, { type Backends } from '../service.js';
import type { CalendarApi, CalendarBackend, CalendarEvent } from '../types.js';

// Nothing here talks to Google or Microsoft. These tests cover what Dayloop
// keeps for each user, and what it asks of their calendar, against a fake.
const calendar = new CalendarService();
const NOW = at('2026-12-07T08:00');
const HOUR = 3_600_000;

before(() => {
  process.env.GOOGLE_CLIENT_ID = 'test-client-id';
  process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret';
  process.env.MICROSOFT_CLIENT_ID = 'test-ms-client-id';
  process.env.MICROSOFT_CLIENT_SECRET = 'test-ms-client-secret';
  process.env.BASE_URL = 'https://dayloop.example';
});
after(cleanUp);

const connect = (userId: string, calendarId: string | null = `cal-${userId}`) =>
  dbClient.calendarAccount.create({
    data: { userId, tokens: { refresh_token: `r-${userId}` }, calendarId },
  });

/** A calendar that keeps its events in memory, and says what was asked of it. */
class FakeCalendar implements CalendarBackend {
  calls: string[] = [];
  events = new Map<string, CalendarEvent>();
  busyTimes: Interval[] = [];
  /** Set to make every call fail. */
  down: Error | null = null;
  /** Tokens the next client is made with. */
  tokens: Tokens[] = [];
  /** Called with the client's `save`, to refresh tokens as a provider would. */
  onClient: (save: (t: Tokens) => Promise<void>) => Promise<void> =
    async () => {};
  private next = 0;

  describe(e: unknown) {
    return `fake: ${(e as Error).message}`;
  }

  api(tokens: Tokens, save: (t: Tokens) => Promise<void>): CalendarApi {
    this.tokens.push(tokens);
    const log = (call: string) => {
      this.calls.push(call);
      if (this.down) throw this.down;
    };
    const ready = this.onClient(save);
    return {
      calendars: async () => {
        log('calendars');
        return [
          { id: 'main', name: 'Me', primary: true },
          { id: 'made-1', name: 'Dayloop', primary: false },
        ];
      },
      createCalendar: async (name) => {
        log(`create ${name}`);
        return 'made-1';
      },
      busy: async (ids) => {
        await ready;
        log(`busy ${ids.join(',')}`);
        return this.busyTimes;
      },
      insertEvent: async (calendarId, event) => {
        log(`insert ${calendarId} ${event.title}`);
        const id = `evt-${++this.next}`;
        this.events.set(id, event);
        return id;
      },
      updateEvent: async (_calendarId, eventId, event) => {
        log(`update ${eventId}`);
        if (!this.events.has(eventId)) return false;
        this.events.set(eventId, event);
        return true;
      },
      deleteEvent: async (_calendarId, eventId) => {
        log(`delete ${eventId}`);
        this.events.delete(eventId);
      },
    };
  }
}

const fakes = () => {
  const google = new FakeCalendar();
  const microsoft = new FakeCalendar();
  const backends: Backends = { google, microsoft };
  return {
    google,
    microsoft,
    service: new CalendarService(dbClient, backends),
  };
};

test("disconnecting forgets only that user's calendar access and events", async () => {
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
    [await calendar.connected(mine), await calendar.connected(theirs)],
    [true, true]
  );

  await calendar.disconnect(mine);

  assert.deepEqual(
    [await calendar.connected(mine), await calendar.connected(theirs)],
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
  const account = await dbClient.calendarAccount.findUniqueOrThrow({
    where: { userId: theirs },
  });
  assert.equal(account.calendarId, `cal-${theirs}`);
});

test('disconnecting keeps the account and turns calendar use off', async () => {
  const userId = await makeUser();
  await connect(userId);
  const user = () => dbClient.user.findUniqueOrThrow({ where: { id: userId } });
  assert.equal((await user()).calendarSync, true);

  await calendar.disconnect(userId);

  assert.equal((await user()).calendarSync, false);
  assert.equal(await calendar.connected(userId), false);
  assert.equal(await calendar.grant(userId), null);
});

test('tokens are merged into what is stored, and nothing is stored without a refresh token', async () => {
  const userId = await makeUser();
  // An access token alone would stop working within the hour.
  assert.equal(
    await calendar.saveTokens(userId, { access_token: 'a1' }),
    false
  );
  assert.equal(await calendar.connected(userId), false);

  assert.equal(
    await calendar.saveTokens(userId, {
      access_token: 'a2',
      refresh_token: 'r1',
      id_token: 'who-signed-in',
    }),
    true
  );
  assert.equal(await calendar.saveTokens(userId, { access_token: 'a3' }), true);
  const account = await dbClient.calendarAccount.findUniqueOrThrow({
    where: { userId },
  });
  // The newest access token, the refresh token from before, no ID token.
  assert.deepEqual(account.tokens, { access_token: 'a3', refresh_token: 'r1' });
  assert.deepEqual(await calendar.grant(userId), {
    provider: 'google',
    token: 'r1',
  });
  assert.equal(redirectUri(), 'https://dayloop.example/oauth/callback');
});

test('a user who is not connected has no busy time and nothing to sync', async () => {
  const userId = await makeUser();
  assert.deepEqual(await calendar.fetchBusy(userId, NOW, NOW + 86_400_000), []);
  await calendar.syncEvents(userId);
  assert.equal(CalendarService.error(userId), null);
  assert.deepEqual(await calendar.listCalendars(userId), []);
});

test('a user who signs in with Microsoft uses Outlook, and only if the server is set up for it', async () => {
  const { google, microsoft, service } = fakes();
  const userId = await makeUser();
  await dbClient.user.update({
    where: { id: userId },
    data: { microsoftId: `tenant:${userId}` },
  });
  await connect(userId);
  assert.equal(await service.provider(userId), 'microsoft');

  // The calendar Dayloop made is left out of the list to choose from.
  assert.deepEqual(
    (await service.listCalendars(userId)).map((c) => c.id),
    ['main', 'made-1']
  );
  await dbClient.calendarAccount.update({
    where: { userId },
    data: { calendarId: 'made-1' },
  });
  assert.deepEqual(
    (await service.listCalendars(userId)).map((c) => c.id),
    ['main']
  );
  assert.deepEqual(google.calls, []);
  assert.deepEqual(microsoft.calls, ['calendars', 'calendars']);
  assert.deepEqual(microsoft.tokens[0], { refresh_token: `r-${userId}` });

  const saved = process.env.MICROSOFT_CLIENT_SECRET;
  delete process.env.MICROSOFT_CLIENT_SECRET;
  try {
    assert.equal(await service.connected(userId), false);
    assert.deepEqual(await service.fetchBusy(userId, NOW, NOW + HOUR), []);
  } finally {
    process.env.MICROSOFT_CLIENT_SECRET = saved;
  }
  assert.equal(await service.connected(userId), true);
});

test('blocks become events: made once, changed in place, remade if deleted by hand, and removed', async () => {
  const { google, service } = fakes();
  const userId = await makeUser();
  await connect(userId, null);
  await addTask(userId, 'Write', 60);
  await new PlanService().planNow(userId, NOW, []);

  await service.syncEvents(userId);

  // Dayloop's calendar is made on the first sync, and kept.
  assert.equal(google.calls[0], 'create Dayloop');
  const account = await dbClient.calendarAccount.findUniqueOrThrow({
    where: { userId },
  });
  assert.equal(account.calendarId, 'made-1');
  const [block] = await dbClient.block.findMany({ where: { userId } });
  assert.ok(block.eventId);
  assert.equal(block.synced, true);
  assert.equal(google.events.get(block.eventId!)!.title, 'Write');
  assert.equal(CalendarService.error(userId), null);

  // A change is patched onto the same event.
  await dbClient.block.update({
    where: { id: block.id },
    data: {
      start: new Date(NOW + HOUR),
      end: new Date(NOW + 2 * HOUR),
      synced: false,
    },
  });
  google.calls = [];
  await service.syncEvents(userId);
  assert.deepEqual(google.calls, [`update ${block.eventId}`]);
  assert.equal(google.events.get(block.eventId!)!.start.getTime(), NOW + HOUR);

  // Deleted by hand in the calendar: made again.
  google.events.delete(block.eventId!);
  await dbClient.block.update({
    where: { id: block.id },
    data: { synced: false },
  });
  google.calls = [];
  await service.syncEvents(userId);
  const remade = await dbClient.block.findUniqueOrThrow({
    where: { id: block.id },
  });
  assert.notEqual(remade.eventId, block.eventId);
  assert.deepEqual(google.calls, [
    `update ${block.eventId}`,
    `insert made-1 Write`,
  ]);

  // Removed from the plan: its event is deleted.
  await dbClient.pendingEventDelete.create({
    data: { userId, eventId: remade.eventId! },
  });
  google.calls = [];
  await service.syncEvents(userId);
  assert.deepEqual(google.calls, [`delete ${remade.eventId}`]);
  assert.equal(
    await dbClient.pendingEventDelete.count({ where: { userId } }),
    0
  );
});

test('when the calendar cannot be reached, the error is kept and the last busy time is used', async () => {
  const { google, service } = fakes();
  const userId = await makeUser();
  await connect(userId);
  google.busyTimes = [
    { start: NOW - HOUR, end: NOW - HOUR / 2 }, // over by the time of the next ask
    { start: NOW + HOUR, end: NOW + 2 * HOUR },
  ];
  assert.deepEqual(
    await service.fetchBusy(userId, NOW - 2 * HOUR, NOW + 3 * HOUR),
    google.busyTimes
  );
  assert.deepEqual(google.calls, ['busy primary']);

  google.down = new Error('no network');
  assert.deepEqual(await service.fetchBusy(userId, NOW, NOW + 3 * HOUR), [
    { start: NOW + HOUR, end: NOW + 2 * HOUR },
  ]);
  assert.equal(CalendarService.error(userId), 'fake: no network');
  await addTask(userId, 'Task', 30);
  await new PlanService().planNow(userId, NOW, []);
  await service.syncEvents(userId);
  assert.equal(
    await dbClient.block.count({ where: { userId, synced: false } }),
    1
  );

  google.down = null;
  await service.syncEvents(userId);
  assert.equal(CalendarService.error(userId), null);
  assert.equal(
    await dbClient.block.count({ where: { userId, synced: false } }),
    0
  );

  // No calendars chosen: no busy time, and the calendar is not asked.
  await dbClient.userSettings.update({
    where: { userId },
    data: { busyCalendars: [] },
  });
  google.calls = [];
  assert.deepEqual(await service.fetchBusy(userId, NOW, NOW + HOUR), []);
  assert.deepEqual(google.calls, []);
});

test('tokens a provider refreshes along the way are merged into what is stored', async () => {
  const { google, service } = fakes();
  const userId = await makeUser();
  await connect(userId);
  google.onClient = (save) =>
    save({ access_token: 'fresh', expiry_date: 42, id_token: 'who' });

  await service.fetchBusy(userId, NOW, NOW + HOUR);

  const account = await dbClient.calendarAccount.findUniqueOrThrow({
    where: { userId },
  });
  assert.deepEqual(account.tokens, {
    refresh_token: `r-${userId}`,
    access_token: 'fresh',
    expiry_date: 42,
  });
});
