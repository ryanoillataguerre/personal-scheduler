import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { at, cleanUp, makeUser } from '../../__tests__/helpers.js';
import PlanService from '../../plan/service.js';
import { BadRequestError, NotFoundError } from '../../utils/errors/index.js';
import dbClient from '../../utils/prisma.js';
import TasksService from '../service.js';

const tasks = new TasksService();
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
