// In a file of its own: each test file is a separate process, so the counts
// kept here do not get in the way of the other tests.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { type Api, cleanUp, startApi } from './helpers.js';

let api: Api;
before(async () => {
  process.env.GOOGLE_CLIENT_ID = 'test-client-id';
  process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret';
  api = await startApi();
});
after(async () => {
  await api.close();
  await cleanUp();
});

test('sign-in attempts are limited for each visitor, by the address the web app passes on', async () => {
  const from = (address: string) =>
    api
      .call('GET', '/auth/google/start', {
        headers: { 'X-Dayloop-Client': address },
      })
      .then((r) => r.status);

  for (let i = 0; i < 30; i++) assert.equal(await from('203.0.113.7'), 200);
  assert.equal(await from('203.0.113.7'), 429);
  const refused = await api.call('GET', '/auth/google/start', {
    headers: { 'X-Dayloop-Client': '203.0.113.7' },
  });
  assert.deepEqual(refused.body, {
    error: {
      name: 'TooManyRequestsError',
      message: 'Too many requests. Wait a minute and try again.',
    },
  });
  // Someone else is not held up.
  assert.equal(await from('203.0.113.8'), 200);
});
