import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  addTask,
  at,
  cleanUp,
  makeUser,
  signIn,
  startApi,
  type Api,
} from '../../__tests__/helpers.js';
import dbClient from '../../utils/prisma.js';
import { parseTarget, type Send } from '../push.js';
import NoticesService, { ALERTS_A_DAY } from '../service.js';

let api: Api;
before(async () => void (api = await startApi()));
after(async () => {
  await api.close();
  await cleanUp();
});

/** What a browser hands over when notifications are allowed. */
const subscription = (host = 'fcm.googleapis.com') => {
  const ecdh = crypto.createECDH('prime256v1');
  return {
    endpoint: `https://${host}/send/${crypto.randomUUID()}`,
    keys: {
      p256dh: ecdh.generateKeys().toString('base64url'),
      auth: crypto.randomBytes(16).toString('base64url'),
    },
  };
};

const record = () => {
  const got: { title: string; tag: string }[] = [];
  const sender: Send = async (_to, payload) => {
    got.push(JSON.parse(payload));
    return 'sent';
  };
  return { got, notices: new NoticesService(dbClient, sender) };
};

const stuck = (userId: string, title: string) =>
  addTask(userId, title, 60).then((id) =>
    dbClient.task.update({ where: { id }, data: { missedCount: 5 } })
  );

test('a thing is told once, and only so many a day', async () => {
  const userId = await makeUser();
  const { got, notices } = record();
  await notices.add(userId, subscription());
  for (let i = 0; i < ALERTS_A_DAY + 1; i++) await stuck(userId, `Task ${i}`);
  await notices.sendDue(userId, at('2027-01-12T10:00'));
  assert.equal(got.length, ALERTS_A_DAY);
  await notices.sendDue(userId, at('2027-01-12T10:05'));
  assert.equal(got.length, ALERTS_A_DAY);
  // The one left over comes the next day, and then nothing more.
  await notices.sendDue(userId, at('2027-01-13T10:00'));
  await notices.sendDue(userId, at('2027-01-13T10:05'));
  assert.equal(got.length, ALERTS_A_DAY + 1);
  assert.equal(new Set(got.map((g) => g.tag)).size, got.length);
});

test('what did not get through is tried again, and a dead device is dropped', async () => {
  const userId = await makeUser();
  await stuck(userId, 'Garage');
  const sub = subscription();
  await new NoticesService().add(userId, sub);
  const now = at('2027-01-12T10:00');
  const down = new NoticesService(dbClient, async () => {
    throw new Error('no network');
  });
  await down.sendDue(userId, now);
  assert.equal(await dbClient.notice.count({ where: { userId } }), 0);

  const { got, notices } = record();
  await notices.sendDue(userId, now);
  assert.equal(got.length, 1);

  await stuck(userId, 'Attic');
  const gone = new NoticesService(dbClient, async () => 'gone');
  await gone.sendDue(userId, now);
  assert.deepEqual(await gone.devices(userId), []);
});

test('over the API: turning a device on and off, and whose it is', async () => {
  const [a, b] = [await makeUser(), await makeUser()];
  const [mine, theirs] = [await signIn(a), await signIn(b)];
  const sub = subscription('web.push.apple.com');
  const on = await api.call('POST', '/notices/devices', {
    headers: mine,
    body: sub,
  });
  assert.equal(on.status, 200);
  assert.equal(on.body.data.devices.length, 1);
  assert.equal(Buffer.from(on.body.data.publicKey, 'base64url').length, 65);

  // Someone else signs in on the same browser: it is theirs now.
  await api.call('POST', '/notices/devices', { headers: theirs, body: sub });
  const left = await api.call('GET', '/notices', { headers: mine });
  assert.deepEqual(left.body.data.devices, []);
  assert.equal(left.body.data.publicKey, on.body.data.publicKey);
  // And the first can't turn it off for them.
  await api.call('DELETE', '/notices/devices', {
    headers: mine,
    body: { endpoint: sub.endpoint },
  });
  const kept = await api.call('GET', '/notices', { headers: theirs });
  assert.equal(kept.body.data.devices.length, 1);

  const times = await api.call('PUT', '/settings', {
    headers: mine,
    body: { morningAt: '06:45', eveningAt: null, alerts: false },
  });
  const { morningAt, eveningAt, weekAt, alerts } = times.body.data.settings;
  assert.deepEqual(
    [morningAt, eveningAt, weekAt, alerts],
    ['06:45', null, '17:00', false]
  );
  const bad = await api.call('PUT', '/settings', {
    headers: mine,
    body: { morningAt: 'early' },
  });
  assert.equal(bad.status, 400);
});

test('messages only go to the makers of browsers', () => {
  for (const endpoint of [
    'http://fcm.googleapis.com/x',
    'https://fcm.googleapis.com.evil.test/x',
    'https://10.0.0.1/x',
    'https://localhost/x',
    'https://fcm.googleapis.com:8443/x',
    'nonsense',
  ]) {
    assert.throws(() => parseTarget({ ...subscription(), endpoint }), endpoint);
  }
  assert.ok(parseTarget(subscription('updates.push.services.mozilla.com')));
});
