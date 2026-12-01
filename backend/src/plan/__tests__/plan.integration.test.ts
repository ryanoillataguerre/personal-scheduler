// Exercises the loop against a real database with a controlled clock.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { DateTime } from 'luxon';
import {
  addTask,
  at,
  cleanUp,
  makeUser,
  ZONE,
} from '../../__tests__/helpers.js';
import BlocksService from '../../blocks/service.js';
import type { Hours } from '../../hours/hours.js';
import TasksService from '../../tasks/service.js';
import dbClient from '../../utils/prisma.js';
import PlanService, { dueTime, startTime } from '../service.js';

const hm = (ms: number | Date) =>
  DateTime.fromMillis(Number(ms), { zone: ZONE }).toFormat('ccc HH:mm');

// Monday has a morning and an evening, Tuesday a morning, and that is all.
const HOURS: Hours = {
  weekly: {
    '1': [
      { start: '09:00', end: '12:00', name: null },
      { start: '19:00', end: '21:00', name: null },
    ],
    '2': [{ start: '09:00', end: '12:00', name: null }],
    '3': [],
    '4': [],
    '5': [],
    '6': [],
    '7': [],
  },
  overrides: {},
};

const plan = new PlanService();
const blocksService = new BlocksService();
const tasks = new TasksService();

const blocks = async (userId: string) =>
  (
    await dbClient.block.findMany({
      where: { userId },
      orderBy: { start: 'asc' },
    })
  ).map(
    (b) =>
      `${b.taskId}:${hm(b.start)}-${hm(b.end).slice(4)}:${b.status.toLowerCase()}`
  );
const task = (id: string) => dbClient.task.findUniqueOrThrow({ where: { id } });

after(cleanUp);

test('a block that passes unmarked goes back in the loop and lands that night', async () => {
  const userId = await makeUser(HOURS);
  const id = await addTask(userId, 'Taxes', 60);
  await plan.planNow(userId, at('2026-11-30T08:00'), []);
  assert.deepEqual(await blocks(userId), [`${id}:Mon 09:00-10:00:planned`]);

  // Under way: the block stays where it is.
  await plan.planNow(userId, at('2026-11-30T09:30'), []);
  assert.deepEqual(await blocks(userId), [`${id}:Mon 09:00-10:00:planned`]);

  // Ended, still inside the 15-minute grace period: not missed yet.
  await plan.planNow(userId, at('2026-11-30T10:10'), []);
  assert.deepEqual(await blocks(userId), [`${id}:Mon 09:00-10:00:planned`]);
  assert.equal((await task(id)).missedCount, 0);

  // Grace over, never marked done: missed, and rescheduled into what is left today.
  const info = await plan.planNow(userId, at('2026-11-30T10:16'), []);
  assert.deepEqual(await blocks(userId), [`${id}:Mon 10:20-11:20:planned`]);
  assert.equal((await task(id)).missedCount, 1);
  assert.equal(info.lastMissed?.count, 1);

  // Missed again with the morning gone: it moves to tonight's hours.
  await plan.planNow(userId, at('2026-11-30T11:40'), []);
  assert.deepEqual(await blocks(userId), [`${id}:Mon 19:00-20:00:planned`]);
  assert.equal((await task(id)).missedCount, 2);

  // And if tonight is missed too, tomorrow morning.
  await plan.planNow(userId, at('2026-11-30T22:00'), []);
  assert.deepEqual(await blocks(userId), [`${id}:Tue 09:00-10:00:planned`]);
  assert.equal((await task(id)).missedCount, 3);
  assert.equal((await task(id)).status, 'Open');

  // What the run found is kept for the app to show.
  const saved = await plan.getInfo(userId);
  assert.deepEqual(saved.lastMissed, { at: at('2026-11-30T22:00'), count: 1 });
  assert.equal(saved.at, at('2026-11-30T22:00'));
});

test('marking blocks done credits the task and finishes it', async () => {
  const userId = await makeUser(HOURS);
  const id = await addTask(userId, 'Deck', 90, 45);
  const meeting = [
    { start: at('2026-12-07T09:45'), end: at('2026-12-07T10:15') },
  ];
  await plan.planNow(userId, at('2026-12-07T08:00'), meeting);
  assert.deepEqual(await blocks(userId), [
    `${id}:Mon 09:00-09:45:planned`,
    `${id}:Mon 10:15-11:00:planned`,
  ]);

  const first = await dbClient.block.findFirstOrThrow({
    where: { userId },
    orderBy: { start: 'asc' },
  });
  await blocksService.complete(userId, first.id, at('2026-12-07T09:50'));
  await plan.planNow(userId, at('2026-12-07T09:50'), meeting);
  assert.equal((await task(id)).doneMin, 45);
  assert.deepEqual(await blocks(userId), [
    `${id}:Mon 09:00-09:45:done`,
    `${id}:Mon 10:15-11:00:planned`,
  ]);

  // Finish the second block ten minutes in: the task completes, the slot is trimmed.
  const second = await dbClient.block.findFirstOrThrow({
    where: { userId, status: 'Planned' },
  });
  await blocksService.complete(userId, second.id, at('2026-12-07T10:25'));
  assert.equal((await task(id)).status, 'Done');
  assert.deepEqual(await blocks(userId), [
    `${id}:Mon 09:00-09:45:done`,
    `${id}:Mon 10:15-10:25:done`,
  ]);

  // Done blocks are a record: later replans leave them alone.
  await plan.planNow(userId, at('2026-12-07T20:00'), []);
  assert.deepEqual(await blocks(userId), [
    `${id}:Mon 09:00-09:45:done`,
    `${id}:Mon 10:15-10:25:done`,
  ]);

  // A block can only be marked once.
  await assert.rejects(
    blocksService.complete(userId, second.id, at('2026-12-07T10:26')),
    /no longer on the plan/
  );
});

test('unchanged blocks keep their calendar event; removed ones queue a delete', async () => {
  const userId = await makeUser(HOURS);
  const a = await addTask(userId, 'A', 60, 30, 2);
  await plan.planNow(userId, at('2026-12-14T08:00'), []);
  await dbClient.block.updateMany({
    where: { userId },
    data: { eventId: 'evt-a', synced: true },
  });

  // Nothing changed: same block, still synced.
  await plan.planNow(userId, at('2026-12-14T08:05'), []);
  const kept = await dbClient.block.findFirstOrThrow({ where: { userId } });
  assert.deepEqual([kept.eventId, kept.synced], ['evt-a', true]);

  // A more important task arrives and takes 09:00, pushing A back.
  const b = await addTask(userId, 'B', 60, 30, 1);
  await plan.planNow(userId, at('2026-12-14T08:10'), []);
  assert.deepEqual(await blocks(userId), [
    `${b}:Mon 09:00-10:00:planned`,
    `${a}:Mon 10:00-11:00:planned`,
  ]);
  const pending = await dbClient.pendingEventDelete.findMany({
    where: { userId },
  });
  assert.deepEqual(
    pending.map((p) => p.eventId),
    ['evt-a']
  );

  // Skipping B frees 09:00 for A again at once.
  const bBlock = await dbClient.block.findFirstOrThrow({
    where: { userId, taskId: b },
  });
  await blocksService.skip(userId, bBlock.id);
  await tasks.finish(userId, b, at('2026-12-14T08:11'));
  await plan.planNow(userId, at('2026-12-14T08:11'), []);
  assert.deepEqual(await blocks(userId), [`${a}:Mon 09:00-10:00:planned`]);
});

test('a due date means the end of that day, and the plan says what is urgent or late', async () => {
  const userId = await makeUser(HOURS);
  assert.equal(hm(dueTime('2026-12-14', ZONE)), 'Tue 00:00'); // Monday the 14th, through midnight
  await dbClient.userSettings.update({
    where: { userId },
    data: { deadlineCushionHours: 0 },
  });

  // Monday has 09:00-12:00 and 19:00-21:00. Five hours of priority 1 work fill it.
  const big = await addTask(userId, 'Big', 300, 60, 1);
  const due = await addTask(userId, 'Due today', 60, 60, 4);
  await dbClient.task.update({
    where: { id: due },
    data: { dueDate: '2026-12-14' },
  });
  const info = await plan.planNow(userId, at('2026-12-14T08:00'), []);
  assert.equal((await blocks(userId))[0], `${due}:Mon 09:00-10:00:planned`);
  assert.deepEqual([info.urgent, info.late], [[due], []]);

  // With no deadline it would have waited behind the priority 1 work.
  await dbClient.task.update({ where: { id: due }, data: { dueDate: null } });
  const relaxed = await plan.planNow(userId, at('2026-12-14T08:05'), []);
  assert.equal((await blocks(userId))[0], `${big}:Mon 09:00-12:00:planned`);
  assert.deepEqual(relaxed.urgent, []);
});

test('a start date holds a task back until that day begins', async () => {
  const userId = await makeUser(HOURS);
  assert.equal(hm(startTime('2026-12-15', ZONE)), 'Tue 00:00');

  // Monday has open hours, but the important task may not start before Tuesday.
  const held = await addTask(userId, 'Held', 60, 60, 1);
  const filler = await addTask(userId, 'Filler', 60, 60, 3);
  await dbClient.task.update({
    where: { id: held },
    data: { startDate: '2026-12-15' },
  });
  await plan.planNow(userId, at('2026-12-14T08:00'), []);
  assert.deepEqual(await blocks(userId), [
    `${filler}:Mon 09:00-10:00:planned`,
    `${held}:Tue 09:00-10:00:planned`,
  ]);

  // Clearing the start date lets it take Monday morning, ahead of the filler.
  await dbClient.task.update({
    where: { id: held },
    data: { startDate: null },
  });
  await plan.planNow(userId, at('2026-12-14T08:05'), []);
  assert.deepEqual(await blocks(userId), [
    `${held}:Mon 09:00-10:00:planned`,
    `${filler}:Mon 10:00-11:00:planned`,
  ]);

  // Once the start date has passed it no longer matters.
  await dbClient.task.update({
    where: { id: held },
    data: { startDate: '2026-12-01' },
  });
  await plan.planNow(userId, at('2026-12-14T08:10'), []);
  assert.equal((await blocks(userId))[0], `${held}:Mon 09:00-10:00:planned`);
});

test('a start date and a deadline on the same day give the task that one day', async () => {
  const userId = await makeUser(HOURS);
  await dbClient.userSettings.update({
    where: { userId },
    data: { deadlineCushionHours: 0 },
  });
  // Starts Tuesday, due by the end of Tuesday: it waits for Tuesday and is on time.
  const id = await addTask(userId, 'Window', 60, 60, 3);
  await dbClient.task.update({
    where: { id },
    data: { startDate: '2026-12-15', dueDate: '2026-12-15' },
  });
  const info = await plan.planNow(userId, at('2026-12-14T08:00'), []);
  assert.deepEqual(await blocks(userId), [`${id}:Tue 09:00-10:00:planned`]);
  assert.deepEqual(info.late, []);
});

test('two blocks missed in one sweep count twice against their task', async () => {
  const userId = await makeUser(HOURS);
  const id = await addTask(userId, 'Split', 240, 60);
  await plan.planNow(userId, at('2026-12-07T08:00'), []);
  assert.deepEqual(await blocks(userId), [
    `${id}:Mon 09:00-12:00:planned`,
    `${id}:Mon 19:00-20:00:planned`,
  ]);
  // Nothing was marked all day. By Tuesday morning both blocks are long past.
  const info = await plan.planNow(userId, at('2026-12-08T08:00'), []);
  assert.equal(info.lastMissed?.count, 2);
  assert.equal((await task(id)).missedCount, 2);
  // Each missed block leaves a record of when it was planned for.
  const outcomes = await dbClient.blockOutcome.findMany({
    where: { userId },
    orderBy: { start: 'asc' },
  });
  assert.deepEqual(
    outcomes.map(
      (o) =>
        `${o.kind}:${o.title}:${hm(o.start)}-${hm(o.end).slice(4)}:${hm(o.at)}`
    ),
    [
      'Missed:Split:Mon 09:00-12:00:Tue 08:00',
      'Missed:Split:Mon 19:00-20:00:Tue 08:00',
    ]
  );
  assert.deepEqual(
    outcomes.map((o) => [o.taskId, o.habitId]),
    [
      [id, null],
      [id, null],
    ]
  );
  // Tuesday morning takes three of the four hours; the last waits for next Monday.
  assert.deepEqual(await blocks(userId), [
    `${id}:Tue 09:00-12:00:planned`,
    `${id}:Mon 09:00-10:00:planned`,
  ]);
  assert.deepEqual(info.unscheduled, []);
});

test("planning one user leaves another user's plan alone", async () => {
  const mine = await makeUser(HOURS);
  const theirs = await makeUser(HOURS);
  const myTask = await addTask(mine, 'Mine', 60);
  const theirTask = await addTask(theirs, 'Theirs', 60);

  await plan.planNow(theirs, at('2026-12-07T08:00'), []);
  const before = await blocks(theirs);
  assert.deepEqual(before, [`${theirTask}:Mon 09:00-10:00:planned`]);

  // My plan is built at a time when their block would count as missed.
  const info = await plan.planNow(mine, at('2026-12-07T11:00'), []);
  assert.deepEqual(await blocks(mine), [`${myTask}:Mon 11:00-12:00:planned`]);
  assert.equal(info.lastMissed, null);
  assert.deepEqual(await blocks(theirs), before);
  assert.equal((await task(theirTask)).missedCount, 0);
  assert.equal((await plan.getInfo(theirs)).at, at('2026-12-07T08:00'));
});

test('replans for one user run one at a time, and callers that arrive mid-run share the next', async () => {
  // replan() reads the real clock, so this user has nothing to plan and the
  // test only looks at how the calls are queued, not at what is planned.
  const userId = await makeUser(HOURS);
  const other = await makeUser(HOURS);
  const first = plan.replan(userId);
  const second = plan.replan(userId);
  const third = plan.replan(userId);
  const elsewhere = plan.replan(other);
  assert.notEqual(first, second); // a run was under way, so this one is queued
  assert.equal(second, third); // and one queued run serves both callers
  const [a, b, c] = await Promise.all([first, second, third, elsewhere]);
  assert.ok(a.at <= b.at);
  assert.equal(b, c);
  // Once everything has settled, a new call starts a run of its own.
  const later = plan.replan(userId);
  assert.notEqual(later, second);
  await later;
});

test('the plan leaves the free time of a block of hours alone, and logged time there is untouched', async () => {
  // Monday morning keeps its first hour free, Monday evening its last.
  const hours: Hours = {
    ...HOURS,
    weekly: {
      ...HOURS.weekly,
      '1': [
        { start: '09:00', end: '12:00', name: null, freeMin: 60 },
        { start: '19:00', end: '21:00', name: null, freeMin: 60 },
      ],
    },
  };
  const userId = await makeUser(hours);
  const now = at('2026-12-07T08:00');
  const a = await addTask(userId, 'A', 240, 30);
  await plan.planNow(userId, now, []);
  assert.deepEqual(await blocks(userId), [
    `${a}:Mon 10:00-12:00:planned`,
    `${a}:Mon 19:00-20:00:planned`,
    `${a}:Tue 09:00-10:00:planned`,
  ]);

  // Half an hour logged at 09:30, inside the free hour: it stays as it is,
  // and the plan still starts at 10:00.
  await tasks.log(userId, a, { minutes: 30 }, at('2026-12-07T09:30'));
  await plan.planNow(userId, at('2026-12-07T09:30'), []);
  assert.deepEqual(await blocks(userId), [
    `${a}:Mon 09:00-09:30:done`,
    `${a}:Mon 10:00-12:00:planned`,
    `${a}:Mon 19:00-20:00:planned`,
    `${a}:Tue 09:00-09:30:planned`,
  ]);
});

test("the plan keeps the calendar's busy time it was built around, from now to the horizon", async () => {
  const userId = await makeUser(HOURS);
  const id = await addTask(userId, 'Taxes', 60);
  const info = await plan.planNow(userId, at('2026-11-30T08:00'), [
    // Two calendars with the same hour, one running on: one stretch.
    { start: at('2026-11-30T09:00'), end: at('2026-11-30T10:00') },
    { start: at('2026-11-30T09:30'), end: at('2026-11-30T10:30') },
    // Over already: of no use to the plan.
    { start: at('2026-11-30T06:00'), end: at('2026-11-30T07:00') },
    // Under way: what is left of it.
    { start: at('2026-11-30T07:30'), end: at('2026-11-30T08:15') },
  ]);
  assert.deepEqual(await blocks(userId), [`${id}:Mon 10:30-11:30:planned`]);
  assert.deepEqual(
    info.busy.map((b) => `${hm(b.start)}-${hm(b.end).slice(4)}`),
    ['Mon 08:00-08:15', 'Mon 09:00-10:30']
  );
  assert.deepEqual((await plan.getInfo(userId)).busy, info.busy);
});
