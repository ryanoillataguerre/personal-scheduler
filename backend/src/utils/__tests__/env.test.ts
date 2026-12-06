import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { missingForSignIn } from '../env.js';

const NAMES = [
  'OWNER_EMAIL',
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'MICROSOFT_CLIENT_ID',
  'MICROSOFT_CLIENT_SECRET',
];
const saved = NAMES.map((n) => process.env[n]);
beforeEach(() => {
  for (const n of NAMES) delete process.env[n];
});
afterEach(() => {
  NAMES.forEach((n, i) => {
    if (saved[i] === undefined) delete process.env[n];
    else process.env[n] = saved[i];
  });
});

test('the settings sign-in needs are named when they are missing', () => {
  assert.deepEqual(missingForSignIn(), [
    'OWNER_EMAIL',
    'GOOGLE_CLIENT_ID',
    'GOOGLE_CLIENT_SECRET',
  ]);

  process.env.OWNER_EMAIL = '  ';
  process.env.GOOGLE_CLIENT_ID = 'id';
  assert.deepEqual(missingForSignIn(), ['OWNER_EMAIL', 'GOOGLE_CLIENT_SECRET']);

  process.env.OWNER_EMAIL = 'me@example.com';
  process.env.GOOGLE_CLIENT_SECRET = 'secret';
  assert.deepEqual(missingForSignIn(), []);
});

test('Microsoft alone is enough, but half of either client is named', () => {
  process.env.OWNER_EMAIL = 'me@outlook.com';
  process.env.MICROSOFT_CLIENT_ID = 'id';
  process.env.MICROSOFT_CLIENT_SECRET = 'secret';
  assert.deepEqual(missingForSignIn(), []);

  // A Google id with no secret is a mistake, even with Microsoft set up.
  process.env.GOOGLE_CLIENT_ID = 'id';
  assert.deepEqual(missingForSignIn(), ['GOOGLE_CLIENT_SECRET']);

  delete process.env.GOOGLE_CLIENT_ID;
  delete process.env.MICROSOFT_CLIENT_SECRET;
  assert.deepEqual(missingForSignIn(), ['MICROSOFT_CLIENT_SECRET']);
});
