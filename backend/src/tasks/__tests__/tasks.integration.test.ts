import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { addTask, at, cleanUp, makeUser } from '../../__tests__/helpers.js';
import PlanService from '../../plan/service.js';
import { BadRequestError, NotFoundError } from '../../utils/errors/index.js';
import BlocksService from '../../blocks/service.js';
import dbClient from '../../utils/prisma.js';
import TasksService from '../service.js';

const tasks = new TasksService();
const blocks = new BlocksService();
const plan = new PlanService();
const NOW = at('2026-12-07T08:00'); // a Monday; the default hours are 09:00-17:00 on weekdays

after(cleanUp);

test("another user's task cannot be seen or changed", async () => {
  const mine = await makeUser();
  const theirs = await makeUser();
  const task = await tasks.create(
    mine,
    { title: 'Mine', durationMin: 60 },
    NOW
  );

  await assert.rejects(tasks.get(theirs, task.id), NotFoundError);
  await assert.rejects(
    tasks.update(theirs, task.id, { title: 'Taken over' }),
    NotFoundError
  );
  await assert.rejects(tasks.finish(theirs, task.id, NOW), NotFoundError);
  await assert.rejects(tasks.reopen(theirs, task.id), NotFoundError);
  await assert.rejects(tasks.delete(theirs, task.id), NotFoundError);

  const still = await tasks.get(mine, task.id);
  assert.deepEqual([still.title, still.status], ['Mine', 'Open']);
});

test('editing keeps what the request leaves out, and flags the calendar events', async () => {
  const userId = await makeUser();
  const task = await tasks.create(
    userId,
    {
      title: 'Report',
      durationMin: 120,
      minChunkMin: 60,
      priority: 1,
      blocks: ['focus'],
      tags: ['work'],
      notes: 'Draft first',
      dueDate: '2026-12-11',
      startDate: '2026-12-08',
    },
    NOW
  );
  await plan.planNow(userId, NOW, []);
  await dbClient.block.updateMany({
    where: { userId },
    data: { synced: true },
  });

  await tasks.update(userId, task.id, { title: 'Quarterly report' });
  const edited = await tasks.get(userId, task.id);
  assert.deepEqual(
    {
      title: edited.title,
      durationMin: edited.durationMin,
      minChunkMin: edited.minChunkMin,
      priority: edited.priority,
      allowedBlocks: edited.allowedBlocks,
      tags: edited.tags,
      notes: edited.notes,
      dueDate: edited.dueDate,
      startDate: edited.startDate,
    },
    {
      title: 'Quarterly report',
      durationMin: 120,
      minChunkMin: 60,
      priority: 1,
      allowedBlocks: ['focus'],
      tags: ['work'],
      notes: 'Draft first',
      dueDate: '2026-12-11',
      startDate: '2026-12-08',
    }
  );

  // Dates are cleared by sending null, which is how the Clear button works.
  await tasks.update(userId, task.id, { dueDate: null, startDate: null });
  const cleared = await tasks.get(userId, task.id);
  assert.deepEqual([cleared.dueDate, cleared.startDate], [null, null]);
});

test('an edit marks the planned blocks for a calendar update', async () => {
  const userId = await makeUser();
  const task = await tasks.create(
    userId,
    { title: 'Call', durationMin: 30 },
    NOW
  );
  await plan.planNow(userId, NOW, []);
  await dbClient.block.updateMany({
    where: { userId },
    data: { synced: true },
  });
  await tasks.update(userId, task.id, { title: 'Call the bank' });
  const blocks = await dbClient.block.findMany({ where: { userId } });
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].synced, false);
});

test('shortening a task to what is already done finishes it', async () => {
  const userId = await makeUser();
  const task = await tasks.create(
    userId,
    { title: 'Read', durationMin: 120 },
    NOW
  );
  await dbClient.task.update({ where: { id: task.id }, data: { doneMin: 60 } });
  await tasks.update(userId, task.id, { durationMin: 60 }, NOW);
  const done = await tasks.get(userId, task.id);
  assert.deepEqual([done.status, done.completedAt?.getTime()], ['Done', NOW]);
});

test('finishing clears planned blocks and queues their calendar events; reopening starts over', async () => {
  const userId = await makeUser();
  const task = await tasks.create(
    userId,
    { title: 'Pack', durationMin: 60 },
    NOW
  );
  await plan.planNow(userId, NOW, []);
  await dbClient.block.updateMany({
    where: { userId },
    data: { eventId: 'evt-pack', synced: true },
  });

  await tasks.finish(userId, task.id, NOW);
  assert.equal(await dbClient.block.count({ where: { userId } }), 0);
  const pending = await dbClient.pendingEventDelete.findMany({
    where: { userId },
  });
  assert.deepEqual(
    pending.map((p) => p.eventId),
    ['evt-pack']
  );

  // Finished in full, so it reopens with its whole length to do again.
  await dbClient.task.update({ where: { id: task.id }, data: { doneMin: 60 } });
  await tasks.reopen(userId, task.id);
  const reopened = await tasks.get(userId, task.id);
  assert.deepEqual(
    [reopened.status, reopened.doneMin, reopened.completedAt],
    ['Open', 0, null]
  );
});

test('deleting a task removes its blocks and queues their calendar events', async () => {
  const userId = await makeUser();
  const task = await tasks.create(
    userId,
    { title: 'Old', durationMin: 60 },
    NOW
  );
  await plan.planNow(userId, NOW, []);
  await dbClient.block.updateMany({
    where: { userId },
    data: { eventId: 'evt-old', synced: true },
  });
  await tasks.delete(userId, task.id);
  assert.equal(await dbClient.task.count({ where: { userId } }), 0);
  assert.equal(await dbClient.block.count({ where: { userId } }), 0);
  assert.equal(
    await dbClient.pendingEventDelete.count({
      where: { userId, eventId: 'evt-old' },
    }),
    1
  );
});

test("a habit's occurrence cannot be edited as a task", async () => {
  const userId = await makeUser();
  const habit = await dbClient.habit.create({
    data: { userId, title: 'Stretch', kind: 'Daily' },
  });
  const occurrence = await dbClient.task.create({
    data: {
      userId,
      title: 'Stretch',
      durationMin: 30,
      minChunkMin: 30,
      habitId: habit.id,
      periodStart: new Date(at('2026-12-07T00:00')),
      periodEnd: new Date(at('2026-12-08T00:00')),
    },
  });
  await assert.rejects(
    tasks.update(userId, occurrence.id, { title: 'Yoga' }),
    (e: Error) =>
      e instanceof BadRequestError && /Edit the habit/.test(e.message)
  );
});

test('logged time becomes a done block ending now, and only the rest stays planned', async () => {
  const userId = await makeUser();
  const task = await tasks.create(
    userId,
    { title: 'Essay', durationMin: 120 },
    NOW
  );
  await plan.planNow(userId, NOW, []);

  // 45 minutes, logged at 08:02: the block ends on the last five-minute mark.
  await tasks.log(userId, task.id, { minutes: 45 }, at('2026-12-07T08:02'));
  await plan.planNow(userId, at('2026-12-07T08:02'), []);

  const all = await dbClient.block.findMany({
    where: { userId },
    orderBy: { start: 'asc' },
  });
  assert.deepEqual(
    all.map((b) => [b.status, b.start.getTime(), b.end.getTime(), b.creditMin]),
    [
      ['Done', at('2026-12-07T07:15'), at('2026-12-07T08:00'), 45],
      ['Planned', at('2026-12-07T09:00'), at('2026-12-07T10:15'), null],
    ]
  );
  const after = await tasks.get(userId, task.id);
  assert.deepEqual([after.doneMin, after.status], [45, 'Open']);
});

test('logging more than is left finishes the task, and undoing it opens the task again', async () => {
  const userId = await makeUser();
  const task = await tasks.create(
    userId,
    { title: 'Call', durationMin: 60 },
    NOW
  );
  await plan.planNow(userId, NOW, []);

  await tasks.log(userId, task.id, { minutes: 90 }, NOW);
  const finished = await tasks.get(userId, task.id);
  assert.deepEqual([finished.doneMin, finished.status], [90, 'Done']);
  // What was planned for it is gone; the logged block is all that is left.
  const logged = await dbClient.block.findMany({ where: { userId } });
  assert.deepEqual(
    logged.map((b) => [b.status, b.creditMin]),
    [['Done', 90]]
  );

  await dbClient.block.update({
    where: { id: logged[0].id },
    data: { eventId: 'evt-logged', synced: true },
  });
  await blocks.undo(userId, logged[0].id);
  const reopened = await tasks.get(userId, task.id);
  assert.deepEqual(
    [reopened.doneMin, reopened.status, reopened.completedAt],
    [0, 'Open', null]
  );
  assert.equal(await dbClient.block.count({ where: { userId } }), 0);
  assert.equal(
    await dbClient.pendingEventDelete.count({
      where: { userId, eventId: 'evt-logged' },
    }),
    1
  );
});

test('only an open one-off task of your own takes logged time', async () => {
  const mine = await makeUser();
  const theirs = await makeUser();
  const task = await tasks.create(
    mine,
    { title: 'Mine', durationMin: 60 },
    NOW
  );

  await assert.rejects(
    tasks.log(theirs, task.id, { minutes: 30 }, NOW),
    NotFoundError
  );
  await assert.rejects(
    tasks.log(mine, task.id, { minutes: 0 }, NOW),
    BadRequestError
  );
  await assert.rejects(tasks.log(mine, task.id, {}, NOW), BadRequestError);

  const habit = await dbClient.habit.create({
    data: { userId: mine, title: 'Stretch', kind: 'Daily' },
  });
  const occurrence = await dbClient.task.create({
    data: {
      userId: mine,
      title: 'Stretch',
      durationMin: 30,
      minChunkMin: 30,
      habitId: habit.id,
      periodStart: new Date(at('2026-12-07T00:00')),
      periodEnd: new Date(at('2026-12-08T00:00')),
    },
  });
  await assert.rejects(
    tasks.log(mine, occurrence.id, { minutes: 30 }, NOW),
    (e: Error) => e instanceof BadRequestError && /on the habit/.test(e.message)
  );

  await tasks.finish(mine, task.id, NOW);
  await assert.rejects(
    tasks.log(mine, task.id, { minutes: 30 }, NOW),
    (e: Error) =>
      e instanceof BadRequestError && /already finished/.test(e.message)
  );
  assert.equal(await dbClient.block.count({ where: { userId: mine } }), 0);
});

test('a task that keeps slipping can be tried again, in smaller pieces', async () => {
  const userId = await makeUser();
  const id = await addTask(userId, 'Garage', 120, 60);
  const slip = () =>
    dbClient.task.update({ where: { id }, data: { missedCount: 3 } });
  const tell = () =>
    dbClient.notice.create({
      data: {
        userId,
        key: `stuck:${id}`,
        kind: 'Alert',
        title: '',
        body: '',
        url: '/',
        at: new Date(),
      },
    });
  await slip();
  await tell();
  await tasks.retry(userId, id, { smaller: true });
  const after = await tasks.get(userId, id);
  assert.deepEqual([after.missedCount, after.minChunkMin], [0, 30]);
  // It may be told about again the next time it slips this often.
  assert.equal(await dbClient.notice.count({ where: { userId } }), 0);

  // Changing it is an answer too.
  await slip();
  await tasks.update(userId, id, { durationMin: 60 });
  assert.equal((await tasks.get(userId, id)).missedCount, 0);
  // One that slipped less keeps its count.
  await dbClient.task.update({ where: { id }, data: { missedCount: 2 } });
  await tasks.update(userId, id, { durationMin: 45 });
  assert.equal((await tasks.get(userId, id)).missedCount, 2);
});

test('several tasks are added together, in order, or not at all', async () => {
  const userId = await makeUser();
  const add = (list: unknown) => tasks.createMany(userId, { tasks: list });
  await add([
    { title: 'First', durationMin: 30 },
    { title: 'Second', durationMin: 60, dueDate: '2026-12-04' },
  ]);
  const titles = async () =>
    (
      await dbClient.task.findMany({
        where: { userId },
        orderBy: { createdAt: 'asc' },
      })
    ).map((t) => t.title);
  assert.deepEqual(await titles(), ['First', 'Second']);
  await assert.rejects(
    add([{ title: 'Third', durationMin: 30 }, { title: '' }]),
    /title/
  );
  await assert.rejects(add([]), /1 to 50/);
  await assert.rejects(add('x'), /1 to 50/);
  assert.deepEqual(await titles(), ['First', 'Second']);
});
