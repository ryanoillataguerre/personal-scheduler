import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addTask,
  at,
  cleanUp,
  FakeGoogle,
  makeUser,
  signIn,
  startApi,
  type Api,
} from '../../__tests__/helpers.js';
import PlanService from '../../plan/service.js';
import dbClient from '../../utils/prisma.js';
import { decrypt } from '../../utils/secrets.js';
import CalendarsService from '../service.js';
import type { RemoteCalendar, RemoteEvent } from '../types.js';

// Nothing here talks to Google or Apple. The reader is a stand-in whose
// calendars each test fills in.
const NOW = at('2026-12-07T08:00');
const HOUR = 3_600_000;
const google = new FakeGoogle();
let api: Api;

class FakeReader {
  list: RemoteCalendar[] = [];
  on = new Map<string, RemoteEvent[] | Error>();
  asked: { id: string; from: number; to: number }[] = [];
  broken: Error | null = null;
  async calendars() {
    if (this.broken) throw this.broken;
    return this.list;
  }
  async events(id: string, from: number, to: number) {
    this.asked.push({ id, from, to });
    const found = this.on.get(id) ?? [];
    if (found instanceof Error) throw found;
    return found.filter((e) => e.start < to && e.end > from);
  }
}
const calendar = (externalId: string, background = false): RemoteCalendar => ({
  externalId,
  name: `Name of ${externalId}`,
  color: '#112233',
  background,
});
const event = (
  title: string,
  iso: string,
  over: Partial<RemoteEvent> = {}
): RemoteEvent => ({
  uid: title,
  title,
  start: at(iso),
  end: at(iso) + HOUR,
  allDay: false,
  busy: true,
  ...over,
});

const PASSWORD = 'abcd-efgh-ijkl-mnop';
async function setUp(list = [calendar('home')]) {
  const userId = await makeUser();
  const reader = new FakeReader();
  reader.list = list;
  const service = new CalendarsService(dbClient, google, () => reader);
  const icloud = () => service.linkIcloud(userId, 'Me@iCloud.com', PASSWORD);
  return { userId, reader, service, icloud };
}

before(async () => {
  process.env.GOOGLE_CLIENT_ID = 'id';
  process.env.GOOGLE_CLIENT_SECRET = 'secret';
  api = await startApi();
});
after(async () => {
  await api.close();
  await cleanUp();
});

test('events are copied in, and what is gone at the next reading goes', async () => {
  const { userId, reader, service, icloud } = await setUp();
  await icloud();
  reader.on.set('home', [
    event('Dentist', '2026-12-07T13:00'),
    event('Lunch', '2026-12-08T12:00'),
  ]);
  await service.refresh(userId, NOW);
  const titles = async () =>
    (await service.events(userId, NOW, NOW + 7 * 24 * HOUR)).map(
      (e) => e.title
    );
  assert.deepEqual(await titles(), ['Dentist', 'Lunch']);

  reader.on.set('home', [event('Lunch', '2026-12-08T13:00')]);
  await service.refresh(userId, NOW);
  assert.deepEqual(await titles(), ['Lunch']);
});

test('an account that stops answering keeps its events and says so', async () => {
  const { userId, reader, service, icloud } = await setUp();
  await icloud();
  reader.on.set('home', [event('Dentist', '2026-12-07T13:00')]);
  await service.refresh(userId, NOW);
  reader.broken = new Error('no route');
  await service.refresh(userId, NOW + 300_000);

  assert.equal((await service.busy(userId, NOW, NOW + 24 * HOUR)).length, 1);
  const [account] = await service.accounts(userId);
  assert.equal(account.error, 'no route');
  assert.equal(account.readAt, NOW);

  reader.broken = null;
  await service.refresh(userId, NOW + 600_000);
  assert.equal((await service.accounts(userId))[0].error, null);
});

test('one calendar that cannot be read does not stop the others', async () => {
  const { userId, reader, service, icloud } = await setUp([
    calendar('a'),
    calendar('b'),
  ]);
  await icloud();
  reader.on.set('a', new Error('403'));
  reader.on.set('b', [event('Dinner', '2026-12-07T19:00')]);
  await service.refresh(userId, NOW);
  assert.equal((await service.events(userId, NOW, NOW + 24 * HOUR)).length, 1);
  assert.equal(
    (await service.accounts(userId))[0].error,
    "Couldn't read Name of a."
  );
});

test('an empty list of calendars is not taken as all of them deleted', async () => {
  const { userId, reader, service, icloud } = await setUp();
  await icloud();
  reader.list = [];
  await service.refresh(userId, NOW);
  assert.equal((await service.accounts(userId))[0].calendars.length, 1);
});

test('the first reading goes back weeks, and later ones a day', async () => {
  const { userId, reader, service } = await setUp();
  await service.linkIcloud(userId, 'me@icloud.com', PASSWORD);
  const first = reader.asked[0];
  assert.ok(first.to - first.from > 80 * 24 * HOUR);
  reader.asked = [];
  await service.refresh(userId);
  assert.ok(Date.now() - reader.asked[0].from < 2 * 24 * HOUR);
});

test('what blocks time: busy events on calendars set to, and an invitation once', async () => {
  const { userId, reader, service, icloud } = await setUp([
    calendar('home'),
    calendar('club'),
    calendar('x#holiday', true),
  ]);
  await icloud();
  reader.on.set('home', [
    event('Free', '2026-12-07T09:00', { busy: false }),
    event('Party', '2026-12-07T19:00'),
  ]);
  reader.on.set('club', [event('Party', '2026-12-07T19:00')]);
  reader.on.set('x#holiday', [event('Holiday', '2026-12-07T10:00')]);
  await service.refresh(userId, NOW);

  const day = () => service.events(userId, NOW, NOW + 24 * HOUR);
  assert.deepEqual(
    (await day()).map((e) => [e.title, e.blocks]),
    [
      ['Free', false],
      ['Holiday', false],
      ['Party', true],
    ]
  );
  const [{ calendars }] = await service.accounts(userId);
  const id = (name: string) => calendars.find((c) => c.name.endsWith(name))!.id;
  await service.setUse(userId, id('home'), 'off');
  await service.setUse(userId, id('club'), 'shown');
  assert.deepEqual(
    (await day()).map((e) => [e.title, e.blocks]),
    [
      ['Holiday', false],
      ['Party', false],
    ]
  );
  assert.deepEqual(await service.busy(userId, NOW, NOW + 24 * HOUR), []);
  await assert.rejects(service.setUse(userId, id('home'), 'nonsense'));
});

test('nothing is planned over an event', async () => {
  const { userId, reader, service, icloud } = await setUp();
  await icloud();
  reader.on.set('home', [
    event('Morning', '2026-12-07T09:00', { end: at('2026-12-07T12:00') }),
  ]);
  await service.refresh(userId, NOW);
  await addTask(userId, 'Task', 60);
  const busy = await service.busy(userId, NOW, NOW + 24 * HOUR);
  await new PlanService().planNow(userId, NOW, busy);
  const block = await dbClient.block.findFirstOrThrow({ where: { userId } });
  assert.equal(block.start.getTime(), at('2026-12-07T12:00'));
});

test('the account signed in with keeps what was ticked, without the Dayloop calendar', async () => {
  const { userId, reader, service } = await setUp();
  await dbClient.user.update({
    where: { id: userId },
    data: { googleSub: `sub-${userId}` },
  });
  await dbClient.googleAccount.create({
    data: { userId, tokens: {}, calendarId: 'dayloop-cal' },
  });
  await dbClient.userSettings.update({
    where: { userId },
    data: { busyCalendars: ['primary', 'family'] },
  });
  reader.list = ['me@gmail.com', 'family', 'club', 'dayloop-cal'].map((id) =>
    calendar(id)
  );
  google.person('link', {
    email: 'me@gmail.com',
    sub: `sub-${userId}`,
    events: true,
  });
  assert.equal(await service.coversSignIn(userId), false);
  await service.linkGoogle(userId, 'link');
  assert.equal(await service.coversSignIn(userId), true);
  const [account] = await service.accounts(userId);
  assert.deepEqual(
    Object.fromEntries(account.calendars.map((c) => [c.name.slice(8), c.use])),
    { 'me@gmail.com': 'blocks', family: 'blocks', club: 'shown' }
  );
  const row = await dbClient.calendarAccount.findFirstOrThrow({
    where: { userId },
  });
  assert.doesNotMatch(row.secret, /refresh-link/);
  assert.deepEqual(decrypt(row.secret), {
    access_token: 'access-link',
    refresh_token: 'refresh-link',
  });

  // It is still what they sign in with, so the grant is left alone.
  await service.remove(userId, account.id);
  assert.deepEqual(google.revoked, []);
});

test('several Google accounts, and removing one takes back its grant', async () => {
  const { userId, service } = await setUp();
  google.person('one', { email: 'one@example.com', events: true });
  google.person('two', { email: 'two@example.com', events: true });
  await service.linkGoogle(userId, 'one');
  await service.linkGoogle(userId, 'two');
  await service.linkGoogle(userId, 'two');
  const accounts = await service.accounts(userId);
  assert.deepEqual(
    accounts.map((a) => a.address),
    ['one@example.com', 'two@example.com']
  );
  await service.remove(userId, accounts[1].id);
  assert.deepEqual(google.revoked, ['refresh-two']);
  assert.equal((await service.accounts(userId)).length, 1);
});

test('what is refused keeps nothing', async () => {
  const { userId, reader, service } = await setUp();
  google.person('unticked', { email: 'a@example.com' });
  google.person('brief', {
    email: 'b@example.com',
    events: true,
    refresh: false,
  });
  await assert.rejects(service.linkGoogle(userId, 'unticked'), /ticked/);
  await assert.rejects(service.linkGoogle(userId, 'brief'), /lasting/);
  await assert.rejects(service.linkGoogle(userId, 'unknown'), /Try again/);
  await assert.rejects(
    service.linkIcloud(userId, 'me@icloud.com', 'my real password'),
    /app-specific/
  );
  reader.broken = new Error('refused');
  await assert.rejects(service.linkIcloud(userId, 'me@icloud.com', PASSWORD));
  assert.equal((await service.accounts(userId)).length, 0);
});

test("another user's accounts and calendars are out of reach", async () => {
  const mine = await setUp();
  await mine.icloud();
  const [account] = await mine.service.accounts(mine.userId);
  const { Authorization } = await signIn(await makeUser());
  const headers = { Authorization };
  const use = await api.call('PUT', `/calendars/${account.calendars[0].id}`, {
    headers,
    body: { use: 'off' },
  });
  assert.equal(use.status, 404);
  const gone = await api.call('DELETE', `/calendars/accounts/${account.id}`, {
    headers,
  });
  assert.equal(gone.status, 404);
  const state = await api.call('GET', '/state', { headers });
  assert.deepEqual(state.body.data.accounts, []);
  assert.deepEqual(state.body.data.events, []);

  const own = await signIn(mine.userId);
  const seen = await api.call('GET', '/state', {
    headers: { Authorization: own.Authorization },
  });
  assert.equal(seen.body.data.accounts.length, 1);
  assert.doesNotMatch(JSON.stringify(seen.body), /secret|abcd-efgh/);
});
