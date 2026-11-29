import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import BackupsService from '../service.js';

const backups = new BackupsService();
const HOUR = 3_600_000;
const T0 = Date.parse('2026-12-01T10:00:00Z');
let dir: string;

/** A stand-in for a dump, written `hoursAfter` T0. */
const touch = (name: string, hoursAfter: number) => {
  const file = path.join(dir, name);
  fs.writeFileSync(file, 'x'.repeat(10));
  const when = new Date(T0 + hoursAfter * HOUR);
  fs.utimesSync(file, when, when);
};

before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dayloop-backups-'));
  process.env.BACKUP_DIR = dir;
  process.env.BACKUP_KEEP = '3';
});

test('lists dumps newest first and ignores everything else', () => {
  assert.deepEqual(backups.status(), { last: null, keep: 3, dir });
  touch('dayloop-20261201-100000.sql.gz', 0);
  touch('dayloop-20261202-100000.sql.gz', 24);
  touch('dayloop-20261203-100000.sql.gz.partial', 48); // a dump still being written
  touch('notes.txt', 72);
  touch('dayloop-20261127-090000.db', 96); // a copy from the SQLite days
  assert.deepEqual(
    backups.list().map((b) => b.file),
    ['dayloop-20261202-100000.sql.gz', 'dayloop-20261201-100000.sql.gz']
  );
  assert.deepEqual(backups.status().last, {
    file: 'dayloop-20261202-100000.sql.gz',
    at: T0 + 24 * HOUR,
    bytes: 10,
  });
});

test('keeps only the newest copies', () => {
  for (let day = 3; day <= 6; day++) {
    touch(`dayloop-2026120${day}-100000.sql.gz`, (day - 1) * 24);
  }
  backups.prune();
  assert.deepEqual(
    backups.list().map((b) => b.file),
    [
      'dayloop-20261206-100000.sql.gz',
      'dayloop-20261205-100000.sql.gz',
      'dayloop-20261204-100000.sql.gz',
    ]
  );
  // Files that are not dumps are never touched.
  assert.ok(fs.existsSync(path.join(dir, 'notes.txt')));
  assert.ok(fs.existsSync(path.join(dir, 'dayloop-20261127-090000.db')));
});

test('a folder that does not exist yet reads as no backups', () => {
  process.env.BACKUP_DIR = path.join(dir, 'missing');
  assert.deepEqual(backups.list(), []);
  process.env.BACKUP_DIR = dir;
});
