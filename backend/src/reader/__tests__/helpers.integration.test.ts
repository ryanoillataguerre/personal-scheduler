// The two helpers for adding a task, over HTTP: POST /read, with OpenRouter
// replaced, and POST /voice, with a stand-in for the voice container.
import { after, afterEach, before, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  cleanUp,
  makeUser,
  signIn,
  startApi,
  type Api,
} from '../../__tests__/helpers.js';
import server from '../../services/server.js';

const realFetch = globalThis.fetch;
let api: Api;
let voice: http.Server;
let voiceUrl = '';
let heard: Buffer = Buffer.alloc(0);
let voiceAnswer: [number, object] = [200, { text: ' Dentist at four. ' }];

before(async () => {
  api = await startApi();
  voice = http.createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on('data', (d) => parts.push(d));
    req.on('end', () => {
      heard = Buffer.concat(parts);
      res.writeHead(voiceAnswer[0]).end(JSON.stringify(voiceAnswer[1]));
    });
  });
  await new Promise<void>((ok) => voice.listen(0, '127.0.0.1', ok));
  voiceUrl = `http://127.0.0.1:${(voice.address() as AddressInfo).port}`;
});
afterEach(() => {
  globalThis.fetch = realFetch;
  delete process.env.OPENROUTER_API_KEY;
  delete process.env.VOICE_URL;
});
after(async () => {
  await api.close();
  voice.close();
  await cleanUp();
});

/** Answer calls to OpenRouter here, and let every other one through. */
function openRouter(status: number, body: object) {
  const calls: { headers: Headers; body: Record<string, unknown> }[] = [];
  globalThis.fetch = async (url, init) => {
    if (!String(url).startsWith('https://openrouter.ai/')) {
      return realFetch(url, init);
    }
    calls.push({
      headers: new Headers(init?.headers),
      body: JSON.parse(String(init?.body)),
    });
    return new Response(JSON.stringify(body), { status });
  };
  return calls;
}
const session = async () => {
  const { Authorization } = await signIn(await makeUser());
  return { Authorization };
};

test('a line goes to the model and comes back as facts', async () => {
  process.env.OPENROUTER_API_KEY = 'key-1';
  const headers = await session();
  const content = JSON.stringify({ title: 'Call mom', durationMin: 30 });
  const calls = openRouter(200, { choices: [{ message: { content } }] });
  const res = await api.call('POST', '/read', {
    headers,
    body: { text: 'call mom for a bit' },
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.title, 'Call mom');
  assert.equal(res.body.data.durationMin, 30);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].headers.get('Authorization'), 'Bearer key-1');
  assert.deepEqual(calls[0].body.provider, {
    require_parameters: true,
    data_collection: 'deny',
  });
});

test('notes go to the model and come back as tasks', async () => {
  process.env.OPENROUTER_API_KEY = 'key-1';
  const headers = await session();
  const content = JSON.stringify({
    tasks: [{ title: 'Send the deck', who: 'Sam' }, { title: 'Book a room' }],
  });
  const calls = openRouter(200, { choices: [{ message: { content } }] });
  const read = (text: unknown) =>
    api.call('POST', '/read/many', { headers, body: { text } });
  const res = await read('Sam: deck.\nWe need a room.');
  assert.equal(res.status, 200);
  assert.deepEqual(
    res.body.data.map((t: { title: string; who: string | null }) => [
      t.title,
      t.who,
    ]),
    [
      ['Send the deck', 'Sam'],
      ['Book a room', null],
    ]
  );
  assert.deepEqual(calls[0].body.provider, {
    require_parameters: true,
    data_collection: 'deny',
  });
  // Too much, or nothing, never leaves the server.
  assert.equal((await read('x'.repeat(12_001))).status, 400);
  assert.equal((await read(['x'])).status, 400);
  assert.equal(calls.length, 1);
});

test('a model that fails is a 502, and does not pass on why', async () => {
  process.env.OPENROUTER_API_KEY = 'key-1';
  const headers = await session();
  const body = { text: 'call mom later' };
  openRouter(402, { error: { message: 'No credit on key-1' } });
  const broke = await api.call('POST', '/read', { headers, body });
  assert.equal(broke.status, 502);
  assert.doesNotMatch(JSON.stringify(broke.body), /key-1/);
  openRouter(200, { choices: [{ message: { content: 'Sure! Here' } }] });
  assert.equal(
    (await api.call('POST', '/read', { headers, body })).status,
    502
  );
});

test('without a key or a voice container, the app is told not to offer them', async () => {
  const headers = await session();
  const off = await api.call('GET', '/state', { headers });
  assert.deepEqual(off.body.data.helpers, { voice: false, reader: false });
  assert.equal(
    (await api.call('POST', '/read', { headers, body: { text: 'x' } })).status,
    400
  );
  process.env.VOICE_URL = voiceUrl;
  process.env.OPENROUTER_API_KEY = 'k';
  const on = await api.call('GET', '/state', { headers });
  assert.deepEqual(on.body.data.helpers, { voice: true, reader: true });
});

test('a recording reaches the voice container byte for byte', async () => {
  process.env.VOICE_URL = voiceUrl;
  const headers = await session();
  const app = server();
  await new Promise<void>((ok) => app.listen(0, '127.0.0.1', ok));
  const port = (app.address() as AddressInfo).port;
  const send = (body: Uint8Array<ArrayBuffer>, extra = {}) =>
    fetch(`http://127.0.0.1:${port}/voice`, {
      method: 'POST',
      headers: {
        ...headers,
        'X-Dayloop': '1',
        'Content-Type': 'audio/webm;codecs=opus',
        ...extra,
      },
      body,
    });
  const bytes = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 255, 128]);
  const ok = await send(bytes);
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { data: { text: 'Dentist at four.' } });
  assert.deepEqual(new Uint8Array(heard), bytes);

  voiceAnswer = [422, {}];
  assert.equal((await send(bytes)).status, 422);
  assert.equal(
    (await send(bytes, { 'Content-Type': 'text/plain' })).status,
    400
  );
  process.env.VOICE_URL = 'http://127.0.0.1:1';
  assert.equal((await send(bytes)).status, 502);
  app.close();
  app.closeAllConnections();
});

test('neither answers without a session', async () => {
  for (const path of ['/read', '/read/many', '/voice']) {
    assert.equal((await api.call('POST', path, { body: {} })).status, 401);
  }
});
