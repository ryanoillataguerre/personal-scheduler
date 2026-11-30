import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { missingForSignIn } from '../env.js';

const NAMES = ['OWNER_EMAIL', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'];
const saved = NAMES.map((n) => process.env[n]);
afterEach(() => {
  NAMES.forEach((n, i) => {
    if (saved[i] === undefined) delete process.env[n];
    else process.env[n] = saved[i];
  });
});

test('the settings sign-in needs are named when they are missing', () => {
  for (const n of NAMES) delete process.env[n];
  assert.deepEqual(missingForSignIn(), NAMES);

  process.env.OWNER_EMAIL = '  ';
  process.env.GOOGLE_CLIENT_ID = 'id';
  assert.deepEqual(missingForSignIn(), ['OWNER_EMAIL', 'GOOGLE_CLIENT_SECRET']);

  process.env.OWNER_EMAIL = 'me@example.com';
  process.env.GOOGLE_CLIENT_SECRET = 'secret';
  assert.deepEqual(missingForSignIn(), []);
});
