// Copies of the database, written by pg_dump as plain files. A separate
// `backup` container writes one every day (see docker-compose.yml); this
// service lists them and makes one on request.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import zlib from 'node:zlib';
import { config } from '../utils/env.js';
import { InternalError } from '../utils/errors/index.js';

const NAME = /^dayloop-\d{8}-\d{6}\.sql\.gz$/;

export interface BackupInfo {
  file: string;
  /** When it was written, epoch milliseconds. */
  at: number;
  bytes: number;
}

export interface BackupStatus {
  last: BackupInfo | null;
  /** How many copies are kept. */
  keep: number;
  dir: string;
}

const stamp = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

/** Run pg_dump and write its output, compressed, to `file`. */
async function dump(file: string): Promise<void> {
  // pg_dump does not understand the ?options Prisma accepts on the address.
  const url = (process.env.DATABASE_URL ?? '').split('?')[0];
  const child = spawn(
    'pg_dump',
    [
      '--dbname',
      url,
      '--clean',
      '--if-exists',
      '--no-owner',
      '--no-privileges',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  );
  let stderr = '';
  child.stderr.on('data', (chunk) => (stderr += chunk));
  const exited = new Promise<void>((resolve, reject) => {
    child.on('error', (e) =>
      reject(new InternalError(`pg_dump could not be run: ${e.message}`))
    );
    child.on('close', (code) =>
      code === 0
        ? resolve()
        : reject(
            new InternalError(
              `pg_dump failed: ${stderr.trim() || `exit code ${code}`}`
            )
          )
    );
  });
  await Promise.all([
    pipeline(
      child.stdout,
      zlib.createGzip(),
      // The dump includes Google sign-ins, so only the owner of the file may read it.
      fs.createWriteStream(file, { mode: 0o600 })
    ),
    exited,
  ]);
}

class BackupsService {
  /** Existing backups, newest first. */
  list(): BackupInfo[] {
    const dir = config.backupDir;
    if (!fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir)
      .filter((f) => NAME.test(f))
      .map((file) => {
        const st = fs.statSync(path.join(dir, file));
        return { file, at: st.mtimeMs, bytes: st.size };
      })
      .sort((a, b) => b.at - a.at);
  }

  status(): BackupStatus {
    return {
      last: this.list()[0] ?? null,
      keep: config.backupKeep,
      dir: config.backupDir,
    };
  }

  /** Drop the oldest copies beyond the number to keep. */
  prune(): void {
    for (const old of this.list().slice(config.backupKeep)) {
      fs.rmSync(path.join(config.backupDir, old.file), { force: true });
    }
  }

  /**
   * Write a complete, consistent copy of the database, then prune. Safe to
   * run while the app is in use.
   */
  async backupNow(now = Date.now()): Promise<BackupInfo> {
    const dir = config.backupDir;
    fs.mkdirSync(dir, { recursive: true });
    const file = `dayloop-${stamp(new Date(now))}.sql.gz`;
    const target = path.join(dir, file);
    const partial = `${target}.partial`;
    fs.rmSync(partial, { force: true });
    try {
      await dump(partial);
    } catch (e) {
      fs.rmSync(partial, { force: true });
      throw e;
    }
    fs.renameSync(partial, target);
    fs.utimesSync(target, new Date(now), new Date(now));
    this.prune();
    return { file, at: now, bytes: fs.statSync(target).size };
  }
}

export default BackupsService;
