// The one-time import, run against a SQLite file shaped like the last SQLite
// release's database and a real Postgres.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DateTime } from 'luxon';
import { at, cleanUp, makeUser, ZONE } from '../../src/__tests__/helpers.js';
import type { Hours } from '../../src/hours/hours.js';
import PlanService from '../../src/plan/service.js';
import StateService from '../../src/state/service.js';
import dbClient from '../../src/utils/prisma.js';
import { importSqlite } from '../import-sqlite.js';

const hm = (d: Date) =>
  DateTime.fromJSDate(d, { zone: ZONE }).toFormat('ccc d HH:mm');

// The tables as the last SQLite release left them.
const SCHEMA = `
  CREATE TABLE tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, priority INTEGER NOT NULL DEFAULT 2,
    duration_min INTEGER NOT NULL, done_min INTEGER NOT NULL DEFAULT 0, min_chunk_min INTEGER NOT NULL,
    blocks TEXT, tags TEXT, notes TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open',
    missed_count INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, completed_at INTEGER, not_before INTEGER,
    habit_id INTEGER, period_start INTEGER, period_end INTEGER, max_chunk_min INTEGER, max_per_day_min INTEGER,
    due_date TEXT, start_date TEXT
  );
  CREATE TABLE blocks (
    id INTEGER PRIMARY KEY AUTOINCREMENT, task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    start INTEGER NOT NULL, end INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'planned', event_id TEXT,
    synced INTEGER NOT NULL DEFAULT 0, credit_min INTEGER
  );
  CREATE TABLE habits (
    id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, kind TEXT NOT NULL, priority INTEGER NOT NULL DEFAULT 2,
    session_min INTEGER NOT NULL DEFAULT 30, days_per_week INTEGER NOT NULL DEFAULT 3,
    weekly_min INTEGER NOT NULL DEFAULT 300, min_chunk_min INTEGER NOT NULL DEFAULT 30, max_per_day_min INTEGER,
    blocks TEXT, tags TEXT, days TEXT, time_from TEXT, time_to TEXT, active INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE pending_deletes (event_id TEXT PRIMARY KEY);
  CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

let dir: string;
let file: string;

// Early on Monday 2026-12-07, before any of that day's planned blocks begin.
const NOW = at('2026-12-07T06:30');

before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dayloop-fixture-'));
  file = path.join(dir, 'dayloop.db');
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  const task = db.prepare(
    `INSERT INTO tasks (id, title, priority, duration_min, done_min, min_chunk_min, blocks, tags, notes, status,
       missed_count, created_at, completed_at, not_before, habit_id, period_start, period_end, max_chunk_min,
       max_per_day_min, due_date, start_date)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const block = db.prepare(
    'INSERT INTO blocks (id, task_id, start, end, status, event_id, synced, credit_min) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const habit = db.prepare(
    `INSERT INTO habits (id, title, kind, priority, session_min, days_per_week, weekly_min, min_chunk_min,
       max_per_day_min, blocks, tags, days, time_from, time_to, active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  // Ids deliberately do not start at 1 or run in step with each other, so a
  // mix-up between a task id and a habit id cannot pass unnoticed.
  habit.run(
    3,
    'Stretch',
    'daily',
    2,
    30,
    3,
    300,
    30,
    null,
    null,
    'health',
    '1,3,5',
    '07:00',
    '08:00',
    1,
    at('2026-11-20T08:00')
  );
  habit.run(
    8,
    'Spanish',
    'hours',
    3,
    30,
    3,
    180,
    30,
    90,
    'focus,home',
    'languages,spanish',
    null,
    null,
    null,
    0,
    at('2026-11-21T08:00')
  );

  // One-off tasks.
  task.run(
    11,
    'Taxes',
    1,
    120,
    60,
    60,
    'focus',
    'money,paperwork',
    'Receipts are in the drawer',
    'open',
    2,
    at('2026-11-25T10:00'),
    null,
    at('2026-12-07T07:00'),
    null,
    null,
    null,
    null,
    null,
    '2026-12-11',
    '2026-12-07'
  );
  task.run(
    12,
    'Call the bank',
    3,
    30,
    30,
    30,
    null,
    null,
    '',
    'done',
    0,
    at('2026-11-26T10:00'),
    at('2026-12-04T09:30'),
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    null
  );
  task.run(
    13,
    'Anywhere',
    2,
    60,
    0,
    60,
    null,
    null,
    '',
    'open',
    0,
    at('2026-11-27T10:00'),
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    null
  );
  // Occurrences of "Stretch": Friday's done, Monday's open.
  task.run(
    20,
    'Stretch',
    2,
    30,
    30,
    30,
    null,
    'health',
    '',
    'done',
    0,
    at('2026-11-20T08:00'),
    at('2026-12-04T07:30'),
    null,
    3,
    at('2026-12-04T00:00'),
    at('2026-12-05T00:00'),
    30,
    30,
    null,
    null
  );
  task.run(
    21,
    'Stretch',
    2,
    30,
    0,
    30,
    null,
    'health',
    '',
    'open',
    0,
    at('2026-11-20T08:00'),
    null,
    null,
    3,
    at('2026-12-07T00:00'),
    at('2026-12-08T00:00'),
    30,
    30,
    null,
    null
  );
  // A lapsed week of the paused "Spanish".
  task.run(
    22,
    'Spanish',
    3,
    180,
    60,
    30,
    'focus,home',
    'languages,spanish',
    '',
    'lapsed',
    1,
    at('2026-11-21T08:00'),
    at('2026-12-07T00:00'),
    null,
    8,
    at('2026-11-30T00:00'),
    at('2026-12-07T00:00'),
    null,
    90,
    null,
    null
  );
  // A finished occurrence of a habit that has since been deleted (habit 5 is gone).
  task.run(
    23,
    'Journal',
    4,
    15,
    15,
    15,
    null,
    null,
    '',
    'done',
    0,
    at('2026-11-10T08:00'),
    at('2026-12-03T21:15'),
    null,
    5,
    at('2026-12-03T00:00'),
    at('2026-12-04T00:00'),
    15,
    15,
    null,
    null
  );

  // Blocks: done ones with credit, and planned ones already on the calendar.
  block.run(
    101,
    11,
    at('2026-12-04T09:00'),
    at('2026-12-04T10:00'),
    'done',
    'evt-taxes-1',
    1,
    60
  );
  block.run(
    102,
    12,
    at('2026-12-04T09:00'),
    at('2026-12-04T09:25'),
    'done',
    'evt-bank',
    1,
    30
  );
  block.run(
    103,
    20,
    at('2026-12-04T07:00'),
    at('2026-12-04T07:30'),
    'done',
    'evt-stretch-fri',
    1,
    30
  );
  block.run(
    104,
    21,
    at('2026-12-07T07:00'),
    at('2026-12-07T07:30'),
    'planned',
    'evt-stretch-mon',
    1,
    null
  );
  block.run(
    105,
    13,
    at('2026-12-07T09:00'),
    at('2026-12-07T10:00'),
    'planned',
    'evt-anywhere',
    1,
    null
  );
  block.run(
    106,
    11,
    at('2026-12-07T10:00'),
    at('2026-12-07T11:00'),
    'planned',
    null,
    0,
    null
  );
  block.run(
    107,
    23,
    at('2026-12-03T21:00'),
    at('2026-12-03T21:15'),
    'done',
    null,
    1,
    15
  );

  db.prepare('INSERT INTO pending_deletes (event_id) VALUES (?), (?)').run(
    'evt-gone-1',
    'evt-gone-2'
  );

  const kv = db.prepare('INSERT INTO kv (key, value) VALUES (?, ?)');
  // Only two settings were ever changed; the rest were the defaults.
  kv.run(
    'settings',
    JSON.stringify({
      zone: ZONE,
      graceMin: 20,
      reminderMin: null,
      busyCalendars: ['primary', 'work@example.com'],
    })
  );
  // Hours saved by an early version: the name was still called "location".
  kv.run(
    'hours',
    JSON.stringify({
      weekly: {
        '1': [
          { start: '09:00', end: '10:00' },
          { start: '10:00', end: '11:00', location: 'Focus' },
        ],
        '2': [{ start: '09:00', end: '10:00', name: 'home', strict: true }],
      },
      overrides: { '2026-12-25': [] },
    })
  );
  kv.run(
    'plan',
    JSON.stringify({
      at: at('2026-12-07T07:55'),
      unscheduled: [
        { taskId: 11, minutes: 0 },
        { taskId: 999, minutes: 30 },
      ],
      urgent: [11],
      late: [],
      lastMissed: { at: at('2026-12-05T10:20'), count: 1 },
    })
  );
  kv.run(
    'google.tokens',
    JSON.stringify({
      refresh_token: 'refresh-me',
      access_token: 'a',
      expiry_date: 1,
    })
  );
  kv.run(
    'google.calendarId',
    JSON.stringify('dayloop-cal@group.calendar.google.com')
  );
  db.close();
});

after(async () => {
  fs.rmSync(dir, { recursive: true, force: true });
  await cleanUp();
});

const READ = {
  tasks: 7,
  habits: 2,
  blocks: 7,
  pendingEventDeletes: 2,
  settings: 1,
  googleAccount: 1,
};

test('a dry run checks everything and keeps nothing', async () => {
  const userId = await makeUser();
  const before = fs.readFileSync(file);
  const result = await importSqlite({ file, userId, dryRun: true });
  assert.deepEqual(result, {
    read: READ,
    written: READ,
    placeholderHabits: 1,
    dryRun: true,
  });
  assert.equal(await dbClient.task.count({ where: { userId } }), 0);
  assert.equal(await dbClient.habit.count({ where: { userId } }), 0);
  assert.equal(await dbClient.googleAccount.count({ where: { userId } }), 0);
  // The SQLite file itself is untouched, and nothing was left beside it.
  assert.ok(before.equals(fs.readFileSync(file)));
  assert.deepEqual(fs.readdirSync(dir), ['dayloop.db']);
});

test('everything is imported under the user, with its links and calendar events intact', async () => {
  const userId = await makeUser();
  const bystander = await makeUser();
  const result = await importSqlite({ file, userId });
  assert.deepEqual(result, {
    read: READ,
    written: READ,
    placeholderHabits: 1,
    dryRun: false,
  });

  // Tasks: every field, with lists as arrays and instants as dates.
  const tasks = await dbClient.task.findMany({
    where: { userId },
    include: { habit: true, plannedBlocks: { orderBy: { start: 'asc' } } },
  });
  const byTitle = (title: string, status?: string) =>
    tasks.find((t) => t.title === title && (!status || t.status === status))!;
  const taxes = byTitle('Taxes');
  assert.deepEqual(
    {
      priority: taxes.priority,
      durationMin: taxes.durationMin,
      doneMin: taxes.doneMin,
      minChunkMin: taxes.minChunkMin,
      allowedBlocks: taxes.allowedBlocks,
      tags: taxes.tags,
      notes: taxes.notes,
      status: taxes.status,
      missedCount: taxes.missedCount,
      dueDate: taxes.dueDate,
      startDate: taxes.startDate,
      notBefore: taxes.notBefore?.getTime(),
      createdAt: taxes.createdAt.getTime(),
      completedAt: taxes.completedAt,
      habitId: taxes.habitId,
    },
    {
      priority: 1,
      durationMin: 120,
      doneMin: 60,
      minChunkMin: 60,
      allowedBlocks: ['focus'],
      tags: ['money', 'paperwork'],
      notes: 'Receipts are in the drawer',
      status: 'Open',
      missedCount: 2,
      dueDate: '2026-12-11',
      startDate: '2026-12-07',
      notBefore: at('2026-12-07T07:00'),
      createdAt: at('2026-11-25T10:00'),
      completedAt: null,
      habitId: null,
    }
  );
  const bank = byTitle('Call the bank');
  assert.deepEqual(
    [bank.status, bank.completedAt?.getTime(), bank.allowedBlocks, bank.tags],
    ['Done', at('2026-12-04T09:30'), [], []]
  );

  // Blocks stay with their tasks, and keep their calendar events.
  const blocksOf = (t: (typeof tasks)[number]) =>
    t.plannedBlocks.map(
      (b) =>
        `${hm(b.start)}-${hm(b.end).split(' ')[2]} ${b.status} ${b.eventId} ${b.synced} ${b.creditMin}`
    );
  assert.deepEqual(blocksOf(taxes), [
    'Fri 4 09:00-10:00 Done evt-taxes-1 true 60',
    'Mon 7 10:00-11:00 Planned null false null',
  ]);
  assert.deepEqual(blocksOf(bank), ['Fri 4 09:00-09:25 Done evt-bank true 30']);
  assert.deepEqual(blocksOf(byTitle('Anywhere')), [
    'Mon 7 09:00-10:00 Planned evt-anywhere true null',
  ]);
  assert.deepEqual(blocksOf(byTitle('Stretch', 'Open')), [
    'Mon 7 07:00-07:30 Planned evt-stretch-mon true null',
  ]);
  assert.ok(
    tasks.every((t) => t.plannedBlocks.every((b) => b.userId === userId))
  );

  // Habits, and the occurrences that belong to them.
  const habits = await dbClient.habit.findMany({
    where: { userId, deletedAt: null },
    orderBy: { createdAt: 'asc' },
  });
  assert.deepEqual(
    habits.map((h) => ({
      title: h.title,
      kind: h.kind,
      priority: h.priority,
      sessionMin: h.sessionMin,
      weeklyMin: h.weeklyMin,
      maxPerDayMin: h.maxPerDayMin,
      allowedBlocks: h.allowedBlocks,
      tags: h.tags,
      days: h.days,
      timeFrom: h.timeFrom,
      timeTo: h.timeTo,
      active: h.active,
      createdAt: h.createdAt.getTime(),
    })),
    [
      {
        title: 'Stretch',
        kind: 'Daily',
        priority: 2,
        sessionMin: 30,
        weeklyMin: 300,
        maxPerDayMin: null,
        allowedBlocks: [],
        tags: ['health'],
        days: [1, 3, 5],
        timeFrom: '07:00',
        timeTo: '08:00',
        active: true,
        createdAt: at('2026-11-20T08:00'),
      },
      {
        title: 'Spanish',
        kind: 'Hours',
        priority: 3,
        sessionMin: 30,
        weeklyMin: 180,
        maxPerDayMin: 90,
        allowedBlocks: ['focus', 'home'],
        tags: ['languages', 'spanish'],
        days: [],
        timeFrom: null,
        timeTo: null,
        active: false,
        createdAt: at('2026-11-21T08:00'),
      },
    ]
  );
  const [stretch, spanish] = habits;
  assert.deepEqual(
    tasks
      .filter((t) => t.habitId === stretch.id)
      .map((t) => [
        t.status,
        hm(t.periodStart!),
        hm(t.periodEnd!),
        t.maxChunkMin,
        t.maxPerDayMin,
      ])
      .sort(),
    [
      ['Done', 'Fri 4 00:00', 'Sat 5 00:00', 30, 30],
      ['Open', 'Mon 7 00:00', 'Tue 8 00:00', 30, 30],
    ]
  );
  const lapsed = byTitle('Spanish');
  assert.deepEqual(
    [
      lapsed.habitId,
      lapsed.status,
      lapsed.doneMin,
      lapsed.maxChunkMin,
      lapsed.maxPerDayMin,
    ],
    [spanish.id, 'Lapsed', 60, null, 90]
  );

  // The occurrence of a habit deleted long ago still points at a habit, one
  // that is marked deleted, so it does not surface as an ordinary task.
  const journal = byTitle('Journal');
  assert.ok(journal.habit);
  assert.ok(journal.habit.deletedAt);
  assert.deepEqual(
    [journal.habit.title, journal.habit.kind, journal.habit.active],
    ['Journal', 'Daily', false]
  );

  // Calendar events waiting to be deleted.
  const pending = await dbClient.pendingEventDelete.findMany({
    where: { userId },
  });
  assert.deepEqual(pending.map((p) => p.eventId).sort(), [
    'evt-gone-1',
    'evt-gone-2',
  ]);

  // Settings: saved values kept, the rest defaults. Hours upgraded. Plan ids mapped.
  const settings = await dbClient.userSettings.findUniqueOrThrow({
    where: { userId },
  });
  assert.deepEqual(
    {
      zone: settings.zone,
      graceMin: settings.graceMin,
      horizonDays: settings.horizonDays,
      bufferMin: settings.bufferMin,
      reminderMin: settings.reminderMin,
      busyCalendars: settings.busyCalendars,
      deadlineCushionHours: settings.deadlineCushionHours,
    },
    {
      zone: ZONE,
      graceMin: 20,
      horizonDays: 14,
      bufferMin: 0,
      reminderMin: null,
      busyCalendars: ['primary', 'work@example.com'],
      deadlineCushionHours: 24,
    }
  );
  const { weekly, overrides } = settings.hours as unknown as Hours;
  assert.deepEqual(
    { weekly, overrides },
    {
      weekly: {
        '1': [
          { start: '09:00', end: '10:00', name: null, strict: false },
          { start: '10:00', end: '11:00', name: 'focus', strict: false },
        ],
        '2': [{ start: '09:00', end: '10:00', name: 'home', strict: true }],
      },
      overrides: { '2026-12-25': [] },
    }
  );
  assert.deepEqual(settings.plan, {
    at: at('2026-12-07T07:55'),
    unscheduled: [{ taskId: taxes.id, minutes: 0 }], // the task that no longer exists is dropped
    urgent: [taxes.id],
    late: [],
    lastMissed: { at: at('2026-12-05T10:20'), count: 1 },
    busy: [], // the first plan fills these in
    weeks: [],
  });

  // The Google sign-in.
  const google = await dbClient.googleAccount.findUniqueOrThrow({
    where: { userId },
  });
  assert.deepEqual(google.tokens, {
    refresh_token: 'refresh-me',
    access_token: 'a',
    expiry_date: 1,
  });
  assert.equal(google.calendarId, 'dayloop-cal@group.calendar.google.com');

  // Nobody else got any of it.
  assert.equal(await dbClient.task.count({ where: { userId: bystander } }), 0);
  assert.equal(
    await dbClient.googleAccount.count({ where: { userId: bystander } }),
    0
  );

  // The app shows it as before: deleted and paused habits behave, and the
  // orphaned occurrence is not listed as a task.
  const state = await new StateService().get(userId, NOW);
  assert.deepEqual(
    state.tasks.filter((t) => !t.habitId).map((t) => t.title),
    ['Taxes', 'Anywhere', 'Call the bank']
  );
  assert.deepEqual(
    state.habits.map((h) => [h.title, h.active]),
    [
      ['Stretch', true],
      ['Spanish', false],
    ]
  );

  // The first replan after the import must not disturb blocks that are still
  // right, or their calendar events would be deleted and made again.
  await new PlanService().planNow(userId, NOW, []);
  const planned = await dbClient.block.findMany({
    where: { userId, status: 'Planned' },
    orderBy: { start: 'asc' },
    include: { task: true },
  });
  assert.deepEqual(
    planned
      .slice(0, 3)
      .map((b) => `${b.task.title} ${hm(b.start)} ${b.eventId} ${b.synced}`),
    [
      'Stretch Mon 7 07:00 evt-stretch-mon true',
      'Anywhere Mon 7 09:00 evt-anywhere true',
      'Taxes Mon 7 10:00 null false',
    ]
  );
  const afterPlan = await dbClient.pendingEventDelete.findMany({
    where: { userId },
  });
  assert.deepEqual(afterPlan.map((p) => p.eventId).sort(), [
    'evt-gone-1',
    'evt-gone-2',
  ]);
});

test('refuses to import over existing data unless forced, and forcing replaces it', async () => {
  const userId = await makeUser();
  await importSqlite({ file, userId });
  await assert.rejects(importSqlite({ file, userId }), /already has data/);
  assert.equal(await dbClient.task.count({ where: { userId } }), 7);

  const again = await importSqlite({ file, userId, force: true });
  assert.deepEqual(again.written, READ);
  assert.equal(await dbClient.task.count({ where: { userId } }), 7); // replaced, not doubled
  assert.equal(await dbClient.block.count({ where: { userId } }), 7);
  assert.equal(await dbClient.habit.count({ where: { userId } }), 3); // two, and the placeholder
});

test('a database from an older version is turned away with instructions', async () => {
  const userId = await makeUser();
  const old = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), 'dayloop-old-')),
    'dayloop.db'
  );
  const db = new DatabaseSync(old);
  db.exec(
    SCHEMA.replace(
      'blocks TEXT, tags TEXT, notes',
      'location TEXT, tags TEXT, notes'
    )
  );
  db.close();
  await assert.rejects(
    importSqlite({ file: old, userId }),
    /"tasks" table has no blocks column.*Start the last SQLite release once/
  );
  await assert.rejects(
    importSqlite({ file: path.join(dir, 'nope.db'), userId }),
    /No file at/
  );
  assert.equal(await dbClient.task.count({ where: { userId } }), 0);
});
