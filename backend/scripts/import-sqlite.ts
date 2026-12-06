// One-time import of the SQLite version's data into Postgres.
//
//   node dist/scripts/import-sqlite.js <path/to/dayloop.db> [--dry-run] [--force]
//
// Everything is imported under the owner (see UsersService.ensureOwner), in
// one transaction: either all of it arrives or none does.
//
//   --dry-run   Do the whole import, check it, then roll it back.
//   --force     Replace what the owner already has. Without it, the script
//               refuses to run when the owner has any data.
//
// The SQLite file is never written to. It is copied to a temporary folder and
// the copy is read, so a read-only mount works.
//
// This assumes the schema of the last SQLite release. Older databases (for
// example with a "location" column where "blocks" is now) were upgraded by
// that release when it started, so start it once before importing.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import type { Prisma } from '@prisma/client';
import { DEFAULT_HOURS, upgradeHours, type Hours } from '../src/hours/hours.js';
import { EMPTY_PLAN, type PlanInfo } from '../src/plan/types.js';
import { normBlocks } from '../src/scheduler/scheduler.js';
import { normTags } from '../src/tags/tags.js';
import UsersService from '../src/users/service.js';
import { config } from '../src/utils/env.js';
import dbClient, { toJson } from '../src/utils/prisma.js';

// ---- What the SQLite database holds ----------------------------------------

interface OldTask {
  id: number;
  title: string;
  priority: number;
  duration_min: number;
  done_min: number;
  min_chunk_min: number;
  blocks: string | null;
  tags: string | null;
  notes: string;
  status: string;
  missed_count: number;
  created_at: number;
  completed_at: number | null;
  not_before: number | null;
  due_date: string | null;
  start_date: string | null;
  habit_id: number | null;
  period_start: number | null;
  period_end: number | null;
  max_chunk_min: number | null;
  max_per_day_min: number | null;
}

interface OldHabit {
  id: number;
  title: string;
  kind: string;
  priority: number;
  session_min: number;
  days_per_week: number;
  weekly_min: number;
  min_chunk_min: number;
  max_per_day_min: number | null;
  blocks: string | null;
  tags: string | null;
  days: string | null;
  time_from: string | null;
  time_to: string | null;
  active: number;
  created_at: number;
}

interface OldBlock {
  id: number;
  task_id: number;
  start: number;
  end: number;
  status: string;
  event_id: string | null;
  synced: number;
  credit_min: number | null;
}

const REQUIRED_COLUMNS: Record<string, string[]> = {
  tasks: [
    'blocks',
    'tags',
    'due_date',
    'start_date',
    'habit_id',
    'period_start',
    'period_end',
    'max_chunk_min',
    'max_per_day_min',
  ],
  habits: ['blocks', 'tags', 'days', 'time_from', 'time_to'],
  blocks: ['credit_min'],
  pending_deletes: ['event_id'],
  kv: ['key', 'value'],
};

const TASK_STATUS = { open: 'Open', done: 'Done', lapsed: 'Lapsed' } as const;
const BLOCK_STATUS = { planned: 'Planned', done: 'Done' } as const;
const HABIT_KIND = { daily: 'Daily', days: 'Days', hours: 'Hours' } as const;

/** Look a stored value up in one of the maps above, or stop the import. */
function mapped<T extends Record<string, string>>(
  map: T,
  value: string,
  what: string
): T[keyof T] {
  if (!(value in map)) throw new Error(`Unknown ${what} "${value}".`);
  return map[value as keyof T];
}

const date = (ms: number | null) => (ms === null ? null : new Date(ms));

// ---- The import ------------------------------------------------------------

export interface Counts {
  tasks: number;
  habits: number;
  blocks: number;
  pendingEventDeletes: number;
  /** 1 when the settings, hours and last plan were carried over. */
  settings: number;
  /** 1 when there was a Google sign-in to carry over. */
  googleAccount: number;
}

export interface ImportResult {
  read: Counts;
  written: Counts;
  /** Deleted habits that finished occurrences still pointed at, recreated as deleted. */
  placeholderHabits: number;
  dryRun: boolean;
}

export interface ImportOptions {
  /** Path to the SQLite file. */
  file: string;
  /** The user everything is imported under. */
  userId: string;
  dryRun?: boolean;
  force?: boolean;
  /** Time zone to fall back on when the old settings never had one saved. */
  defaultZone?: string;
}

/** Thrown inside the transaction to undo a dry run. */
class DryRun extends Error {
  constructor(public result: ImportResult) {
    super('dry run');
  }
}

/** Open a private copy of the SQLite file, so the original is never touched. */
function openCopy(file: string): { sqlite: DatabaseSync; dir: string } {
  if (!fs.existsSync(file)) throw new Error(`No file at ${file}.`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dayloop-import-'));
  const copy = path.join(dir, 'dayloop.db');
  fs.copyFileSync(file, copy);
  // Changes not yet folded into the main file live beside it. Take them too.
  for (const suffix of ['-wal', '-shm']) {
    if (fs.existsSync(file + suffix))
      fs.copyFileSync(file + suffix, copy + suffix);
  }
  return { sqlite: new DatabaseSync(copy), dir };
}

function checkSchema(sqlite: DatabaseSync): void {
  for (const [table, columns] of Object.entries(REQUIRED_COLUMNS)) {
    const have = new Set(
      (
        sqlite.prepare(`PRAGMA table_info(${table})`).all() as {
          name: string;
        }[]
      ).map((c) => c.name)
    );
    const missing = columns.filter((c) => !have.has(c));
    if (missing.length) {
      throw new Error(
        `The "${table}" table has no ${missing.join(', ')} column. This database is from an older Dayloop. ` +
          'Start the last SQLite release once so it upgrades the file, then import again.'
      );
    }
  }
}

export async function importSqlite(
  options: ImportOptions
): Promise<ImportResult> {
  const { file, userId, dryRun = false, force = false } = options;
  const { sqlite, dir } = openCopy(file);
  try {
    checkSchema(sqlite);
    const all = <T>(sql: string) => sqlite.prepare(sql).all() as T[];
    const oldHabits = all<OldHabit>('SELECT * FROM habits ORDER BY id');
    const oldTasks = all<OldTask>('SELECT * FROM tasks ORDER BY id');
    const oldBlocks = all<OldBlock>('SELECT * FROM blocks ORDER BY id');
    const oldDeletes = all<{ event_id: string }>(
      'SELECT event_id FROM pending_deletes'
    );
    const kv = new Map(
      all<{ key: string; value: string }>('SELECT key, value FROM kv').map(
        (row) => [row.key, JSON.parse(row.value) as unknown]
      )
    );
    const tokens = kv.get('google.tokens') ?? null;

    // New ids, with a map from the old integer ones so links survive.
    const habitIds = new Map(oldHabits.map((h) => [h.id, randomUUID()]));
    const taskIds = new Map(oldTasks.map((t) => [t.id, randomUUID()]));

    const habits: Prisma.HabitCreateManyInput[] = oldHabits.map((h) => ({
      id: habitIds.get(h.id)!,
      userId,
      title: h.title,
      kind: mapped(HABIT_KIND, h.kind, 'habit kind'),
      priority: h.priority,
      sessionMin: h.session_min,
      daysPerWeek: h.days_per_week,
      weeklyMin: h.weekly_min,
      minChunkMin: h.min_chunk_min,
      maxPerDayMin: h.max_per_day_min,
      allowedBlocks: normBlocks(h.blocks),
      tags: normTags(h.tags),
      days: (h.days ?? '')
        .split(',')
        .map(Number)
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= 7),
      timeFrom: h.time_from,
      timeTo: h.time_to,
      active: h.active === 1,
      createdAt: new Date(h.created_at),
    }));

    // The SQLite version deleted a habit's row outright and left its finished
    // occurrences pointing at nothing. Here they need a habit to point at, or
    // they would turn up on the Tasks tab, so each gets one that is already
    // marked deleted.
    const placeholders: Prisma.HabitCreateManyInput[] = [];
    for (const t of oldTasks) {
      if (t.habit_id === null || habitIds.has(t.habit_id)) continue;
      const id = randomUUID();
      habitIds.set(t.habit_id, id);
      const daily =
        t.period_start !== null &&
        t.period_end !== null &&
        t.period_end - t.period_start <= 25 * 3_600_000;
      placeholders.push({
        id,
        userId,
        title: t.title,
        kind: daily ? 'Daily' : t.max_chunk_min ? 'Days' : 'Hours',
        priority: t.priority,
        active: false,
        createdAt: new Date(t.created_at),
        deletedAt: new Date(t.completed_at ?? t.created_at),
      });
    }

    const tasks: Prisma.TaskCreateManyInput[] = oldTasks.map((t) => ({
      id: taskIds.get(t.id)!,
      userId,
      title: t.title,
      priority: t.priority,
      durationMin: t.duration_min,
      doneMin: t.done_min,
      minChunkMin: t.min_chunk_min,
      maxChunkMin: t.max_chunk_min,
      maxPerDayMin: t.max_per_day_min,
      allowedBlocks: normBlocks(t.blocks),
      tags: normTags(t.tags),
      notes: t.notes,
      status: mapped(TASK_STATUS, t.status, 'task status'),
      missedCount: t.missed_count,
      dueDate: t.due_date,
      startDate: t.start_date,
      notBefore: date(t.not_before),
      habitId: t.habit_id === null ? null : habitIds.get(t.habit_id)!,
      periodStart: date(t.period_start),
      periodEnd: date(t.period_end),
      createdAt: new Date(t.created_at),
      completedAt: date(t.completed_at),
    }));

    const blocks: Prisma.BlockCreateManyInput[] = oldBlocks.map((b) => {
      const taskId = taskIds.get(b.task_id);
      if (!taskId) {
        throw new Error(
          `Block ${b.id} belongs to task ${b.task_id}, which does not exist.`
        );
      }
      return {
        userId,
        taskId,
        start: new Date(b.start),
        end: new Date(b.end),
        status: mapped(BLOCK_STATUS, b.status, 'block status'),
        // Without these two the first sync would create every event a second time.
        eventId: b.event_id,
        synced: b.synced === 1,
        creditMin: b.credit_min,
      };
    });

    const oldSettings = (kv.get('settings') ?? {}) as Record<string, unknown>;
    const pick = <T>(key: string, fallback: T): T =>
      key in oldSettings ? (oldSettings[key] as T) : fallback;
    const oldPlan = {
      ...EMPTY_PLAN,
      ...((kv.get('plan') ?? {}) as Record<string, unknown>),
    } as unknown as {
      at: number;
      unscheduled: { taskId: number; minutes: number }[];
      urgent: number[];
      late: number[];
      lastMissed: PlanInfo['lastMissed'];
    };
    const known = (id: number) => taskIds.has(id);
    const plan: PlanInfo = {
      at: oldPlan.at,
      unscheduled: oldPlan.unscheduled
        .filter((u) => known(u.taskId))
        .map((u) => ({ taskId: taskIds.get(u.taskId)!, minutes: u.minutes })),
      urgent: oldPlan.urgent.filter(known).map((id) => taskIds.get(id)!),
      late: oldPlan.late.filter(known).map((id) => taskIds.get(id)!),
      lastMissed: oldPlan.lastMissed,
      // The old database kept no busy time; the first plan fills it in.
      busy: [],
    };
    const settings = {
      zone: pick('zone', options.defaultZone ?? config.defaultZone),
      graceMin: pick('graceMin', 15),
      horizonDays: pick('horizonDays', 14),
      bufferMin: pick('bufferMin', 0),
      reminderMin: pick<number | null>('reminderMin', 0),
      busyCalendars: pick('busyCalendars', ['primary']),
      deadlineCushionHours: pick('deadlineCushionHours', 24),
      hours: toJson(upgradeHours((kv.get('hours') ?? DEFAULT_HOURS) as Hours)),
      plan: toJson(plan),
    };

    const read: Counts = {
      tasks: oldTasks.length,
      habits: oldHabits.length,
      blocks: oldBlocks.length,
      pendingEventDeletes: oldDeletes.length,
      settings: 1,
      googleAccount: tokens ? 1 : 0,
    };

    // What must be true afterwards, worked out from SQLite alone: which task
    // each block belongs to, and which habit each occurrence belongs to.
    const expectedLinks = links(
      all<{ title: string; start: number; end: number }>(
        'SELECT t.title, b.start, b.end FROM blocks b JOIN tasks t ON t.id = b.task_id'
      ).map((r) => `${r.title}|${r.start}|${r.end}`),
      all<{ habit: string; task: string; period_start: number }>(
        'SELECT h.title AS habit, t.title AS task, t.period_start FROM tasks t JOIN habits h ON h.id = t.habit_id'
      ).map((r) => `${r.habit}|${r.task}|${r.period_start}`)
    );

    try {
      return await dbClient.$transaction(
        async (tx) => {
          const user = await tx.user.findUnique({ where: { id: userId } });
          if (!user) throw new Error(`There is no user ${userId}.`);
          const existing =
            (await tx.task.count({ where: { userId } })) +
            (await tx.habit.count({ where: { userId } })) +
            (await tx.block.count({ where: { userId } })) +
            (await tx.pendingEventDelete.count({ where: { userId } })) +
            (await tx.calendarAccount.count({ where: { userId } }));
          if (existing && !force) {
            throw new Error(
              'This user already has data. Nothing was imported. Run again with --force to replace it.'
            );
          }
          if (existing) {
            await tx.task.deleteMany({ where: { userId } }); // takes its blocks along
            await tx.habit.deleteMany({ where: { userId } });
            await tx.pendingEventDelete.deleteMany({ where: { userId } });
            await tx.calendarAccount.deleteMany({ where: { userId } });
          }

          await tx.habit.createMany({ data: [...habits, ...placeholders] });
          await tx.task.createMany({ data: tasks });
          await tx.block.createMany({ data: blocks });
          await tx.pendingEventDelete.createMany({
            data: oldDeletes.map((d) => ({ userId, eventId: d.event_id })),
          });
          await tx.userSettings.upsert({
            where: { userId },
            create: { userId, ...settings },
            update: settings,
          });
          if (tokens) {
            await tx.calendarAccount.create({
              data: {
                userId,
                tokens: toJson(tokens),
                calendarId: (kv.get('google.calendarId') as string) ?? null,
              },
            });
          }

          // Count what actually arrived, and check the links, before committing.
          const written: Counts = {
            tasks: await tx.task.count({ where: { userId } }),
            habits: await tx.habit.count({
              where: { userId, deletedAt: null },
            }),
            blocks: await tx.block.count({ where: { userId } }),
            pendingEventDeletes: await tx.pendingEventDelete.count({
              where: { userId },
            }),
            settings: await tx.userSettings.count({ where: { userId } }),
            googleAccount: await tx.calendarAccount.count({
              where: { userId },
            }),
          };
          const result: ImportResult = {
            read,
            written,
            placeholderHabits: placeholders.length,
            dryRun,
          };
          const off = (Object.keys(read) as (keyof Counts)[]).filter(
            (k) => read[k] !== written[k]
          );
          if (off.length) {
            throw new ImportMismatch(
              `Row counts do not match for: ${off.join(', ')}.`,
              result
            );
          }
          const writtenBlocks = await tx.block.findMany({
            where: { userId },
            select: {
              start: true,
              end: true,
              task: { select: { title: true } },
            },
          });
          const writtenOccurrences = await tx.task.findMany({
            where: { userId, habit: { deletedAt: null } },
            select: {
              title: true,
              periodStart: true,
              habit: { select: { title: true } },
            },
          });
          const actualLinks = links(
            writtenBlocks.map(
              (b) => `${b.task.title}|${b.start.getTime()}|${b.end.getTime()}`
            ),
            writtenOccurrences.map(
              (t) =>
                `${t.habit!.title}|${t.title}|${t.periodStart?.getTime() ?? null}`
            )
          );
          if (actualLinks !== expectedLinks) {
            throw new ImportMismatch(
              'Blocks or habit occurrences are not attached to the same tasks and habits as before.',
              result
            );
          }

          if (dryRun) throw new DryRun(result);
          return result;
        },
        { maxWait: 10_000, timeout: 120_000 }
      );
    } catch (e) {
      if (e instanceof DryRun) return e.result;
      throw e;
    }
  } finally {
    sqlite.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** Thrown when what was written does not match what was read. Nothing is kept. */
export class ImportMismatch extends Error {
  constructor(
    message: string,
    public result: ImportResult
  ) {
    super(message);
    this.name = 'ImportMismatch';
  }
}

/** A fingerprint of which block belongs to which task, and which occurrence to which habit. */
const links = (blocks: string[], occurrences: string[]) =>
  JSON.stringify([blocks.sort(), occurrences.sort()]);

// ---- Command line ----------------------------------------------------------

const LABELS: Record<keyof Counts, string> = {
  tasks: 'tasks',
  habits: 'habits',
  blocks: 'blocks',
  pendingEventDeletes: 'pending event deletes',
  settings: 'settings and hours',
  googleAccount: 'Google sign-in',
};

export function report(result: ImportResult): string {
  const lines = [
    `${'table'.padEnd(24)}${'read'.padStart(8)}${'written'.padStart(10)}`,
  ];
  for (const key of Object.keys(LABELS) as (keyof Counts)[]) {
    lines.push(
      `${LABELS[key].padEnd(24)}${String(result.read[key]).padStart(8)}${String(result.written[key]).padStart(10)}`
    );
  }
  if (result.placeholderHabits) {
    lines.push(
      `Also recreated ${result.placeholderHabits} deleted habit(s), still marked deleted, for finished occurrences that pointed at them.`
    );
  }
  return lines.join('\n');
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  const flags = new Set(args.filter((a) => a.startsWith('--')));
  const [file] = args.filter((a) => !a.startsWith('--'));
  const unknown = [...flags].filter(
    (f) => f !== '--dry-run' && f !== '--force'
  );
  if (!file || unknown.length) {
    console.error(
      'Usage: node dist/scripts/import-sqlite.js <path/to/dayloop.db> [--dry-run] [--force]'
    );
    return 2;
  }
  const dryRun = flags.has('--dry-run');
  try {
    // On a new database there is no owner yet. One is made here, with the
    // OWNER_EMAIL address, and signing in with that address claims it.
    const users = new UsersService();
    const userId =
      (await users.ensureOwner()) ??
      (await users.create({ email: config.ownerEmail })).id;
    console.log(
      `Importing ${file} for the owner (user ${userId})${dryRun ? ', as a dry run' : ''}.`
    );
    const result = await importSqlite({
      file,
      userId,
      dryRun,
      force: flags.has('--force'),
    });
    console.log(report(result));
    console.log(
      dryRun
        ? 'Dry run: everything checked out, and nothing was kept.'
        : 'Imported. The plan is rebuilt at the next replan, within 5 minutes.'
    );
    return 0;
  } catch (e) {
    if (e instanceof ImportMismatch) console.error(report(e.result));
    console.error(`Import failed: ${(e as Error).message}`);
    return 1;
  } finally {
    await dbClient.$disconnect();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().then((code) => process.exit(code));
}
