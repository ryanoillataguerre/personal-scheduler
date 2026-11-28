import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { addTask, cleanUp, makeUser } from '../../__tests__/helpers.js';
import dbClient from '../../utils/prisma.js';
import BackupsService from '../service.js';

const backups = new BackupsService();
const T0 = Date.parse('2026-12-01T10:00:00Z');
let dir: string;

/**
 * "Back up now" needs a pg_dump at least as new as the database server. The
 * Docker images have one; a laptop may have none, or an older one. Returns
 * why the tests cannot run here, or null when they can.
 */
async function cannotDump(): Promise<string | null> {
  const found = spawnSync('pg_dump', ['--version'], { encoding: 'utf8' });
  if (found.status !== 0) return 'pg_dump is not installed';
  const client = Number(/(\d+)(\.\d+)*\s*(\(|$)/m.exec(found.stdout)?.[1]);
  const [row] = await dbClient.$queryRaw<
    { v: string }[]
  >`SELECT current_setting('server_version_num') AS v`;
  const server = Math.floor(Number(row.v) / 10000);
  return client >= server
    ? null
    : `pg_dump ${client} is older than the PostgreSQL ${server} server`;
}

before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dayloop-backups-'));
  process.env.BACKUP_DIR = dir;
  process.env.BACKUP_KEEP = '2';
});
after(cleanUp);

test('a backup is a complete, readable dump of the database', async (t) => {
  const why = await cannotDump();
  if (why) return t.skip(why);
  const userId = await makeUser();
  await addTask(userId, 'Taxes for the backup test', 60);

  const made = await backups.backupNow(T0);
  assert.match(made.file, /^dayloop-\d{8}-\d{6}\.sql\.gz$/);
  assert.equal(made.at, T0);
  assert.deepEqual(fs.readdirSync(dir), [made.file]); // no partial file left behind
  assert.equal(fs.statSync(path.join(dir, made.file)).mode & 0o077, 0); // private to its owner

  const sql = zlib
    .gunzipSync(fs.readFileSync(path.join(dir, made.file)))
    .toString();
  assert.match(sql, /CREATE TABLE public\.tasks/);
  assert.match(sql, /Taxes for the backup test/);
  assert.match(sql, /PostgreSQL database dump complete/);
  assert.deepEqual(backups.status().last, made);

  // Older copies beyond the number to keep are dropped as new ones are made.
  await backups.backupNow(T0 + 86_400_000);
  const newest = await backups.backupNow(T0 + 2 * 86_400_000);
  const kept = backups.list();
  assert.equal(kept.length, 2);
  assert.equal(kept[0].file, newest.file);
});

test('a failed dump says why and leaves nothing behind', async (t) => {
  const why = await cannotDump();
  if (why) return t.skip(why);
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'dayloop-backups-'));
  const url = process.env.DATABASE_URL;
  process.env.BACKUP_DIR = empty;
  process.env.DATABASE_URL = 'postgres://nobody:wrong@127.0.0.1:1/none';
  try {
    await assert.rejects(backups.backupNow(T0), /pg_dump failed/);
    assert.deepEqual(fs.readdirSync(empty), []);
  } finally {
    process.env.DATABASE_URL = url;
    process.env.BACKUP_DIR = dir;
  }
});
