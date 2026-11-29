import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withUserLock } from '../lock.js';

const tick = () => new Promise((resolve) => setImmediate(resolve));

test("one user's changes run one at a time, in the order they arrived", async () => {
  const log: string[] = [];
  const job = (name: string) => async () => {
    log.push(`${name} start`);
    await tick();
    await tick();
    log.push(`${name} end`);
    return name;
  };
  const results = await Promise.all([
    withUserLock('a', job('first')),
    withUserLock('a', job('second')),
    withUserLock('a', job('third')),
  ]);
  assert.deepEqual(results, ['first', 'second', 'third']);
  assert.deepEqual(log, [
    'first start',
    'first end',
    'second start',
    'second end',
    'third start',
    'third end',
  ]);
});

test('different users do not wait for each other', async () => {
  const log: string[] = [];
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  const slow = withUserLock('a', async () => {
    await held;
    log.push('a done');
  });
  await withUserLock('b', async () => {
    log.push('b done');
  });
  release();
  await slow;
  assert.deepEqual(log, ['b done', 'a done']);
});

test('a failed change does not block the ones behind it', async () => {
  const failed = withUserLock('a', async () => {
    throw new Error('boom');
  });
  const next = withUserLock('a', async () => 'ran');
  await assert.rejects(failed, /boom/);
  assert.equal(await next, 'ran');
});
