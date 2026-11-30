import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { addTask, at, cleanUp, makeUser } from '../../__tests__/helpers.js';
import PlanService from '../../plan/service.js';
import { BadRequestError } from '../../utils/errors/index.js';
import dbClient from '../../utils/prisma.js';
import BlocksService from '../service.js';

const blocks = new BlocksService();
const plan = new PlanService();
const NOW = at('2026-12-07T08:00'); // a Monday; the default hours are 09:00-17:00 on weekdays

after(cleanUp);

test("another user's block cannot be marked done or skipped", async () => {
  const mine = await makeUser();
  const theirs = await makeUser();
  const taskId = await addTask(mine, 'Mine', 60);
  await plan.planNow(mine, NOW, []);
  const block = await dbClient.block.findFirstOrThrow({
    where: { userId: mine },
  });

  // To anyone else the block does not exist, which reads as "not on the plan".
  await assert.rejects(blocks.complete(theirs, block.id, NOW), BadRequestError);
  await assert.rejects(blocks.skip(theirs, block.id), BadRequestError);

  const after = await dbClient.block.findUniqueOrThrow({
    where: { id: block.id },
  });
  assert.equal(after.status, 'Planned');
  const task = await dbClient.task.findUniqueOrThrow({ where: { id: taskId } });
  assert.deepEqual(
    [task.doneMin, task.missedCount, task.notBefore],
    [0, 0, null]
  );
});

test('"Not now" holds the task until the skipped block would have ended', async () => {
  const userId = await makeUser();
  const taskId = await addTask(userId, 'Later', 60);
  await plan.planNow(userId, NOW, []);
  const block = await dbClient.block.findFirstOrThrow({ where: { userId } });
  await dbClient.block.update({
    where: { id: block.id },
    data: { eventId: 'evt-later', synced: true },
  });

  await blocks.skip(userId, block.id, at('2026-12-07T08:30'));
  const task = await dbClient.task.findUniqueOrThrow({ where: { id: taskId } });
  assert.equal(task.missedCount, 1);
  // The skipped block is gone from the plan, and a record of it is kept.
  const outcomes = await dbClient.blockOutcome.findMany({ where: { userId } });
  assert.deepEqual(
    outcomes.map((o) => [
      o.kind,
      o.title,
      o.taskId,
      o.start.getTime(),
      o.end.getTime(),
      o.at.getTime(),
    ]),
    [
      [
        'Skipped',
        'Later',
        taskId,
        block.start.getTime(),
        block.end.getTime(),
        at('2026-12-07T08:30'),
      ],
    ]
  );
  assert.equal(task.notBefore?.getTime(), at('2026-12-07T10:00'));
  assert.equal(
    await dbClient.pendingEventDelete.count({
      where: { userId, eventId: 'evt-later' },
    }),
    1
  );

  // Planned again straight away, it starts where the skipped block ended.
  await plan.planNow(userId, NOW, []);
  const next = await dbClient.block.findFirstOrThrow({ where: { userId } });
  assert.equal(next.start.getTime(), at('2026-12-07T10:00'));
});

test('a block finished early gives the rest of its slot back', async () => {
  const userId = await makeUser();
  const taskId = await addTask(userId, 'Long', 120, 60);
  await plan.planNow(userId, NOW, []);
  const block = await dbClient.block.findFirstOrThrow({ where: { userId } });
  // 09:00 to 11:00, marked done at 09:42: the block is trimmed to 09:45.
  await blocks.complete(userId, block.id, at('2026-12-07T09:42'));
  const done = await dbClient.block.findUniqueOrThrow({
    where: { id: block.id },
  });
  assert.deepEqual(
    [done.status, done.end.getTime(), done.creditMin, done.synced],
    ['Done', at('2026-12-07T09:45'), 120, false]
  );
  // The whole block is credited, which finishes the task.
  const task = await dbClient.task.findUniqueOrThrow({ where: { id: taskId } });
  assert.deepEqual([task.doneMin, task.status], [120, 'Done']);
});

test('only a done block of your own can be taken back', async () => {
  const mine = await makeUser();
  const theirs = await makeUser();
  const taskId = await addTask(mine, 'Mine', 120, 60);
  await plan.planNow(mine, NOW, []);
  const block = await dbClient.block.findFirstOrThrow({
    where: { userId: mine },
  });

  // Still on the plan: there is nothing to take back yet.
  await assert.rejects(blocks.undo(mine, block.id), BadRequestError);

  await blocks.complete(mine, block.id, at('2026-12-07T11:00'));
  await assert.rejects(blocks.undo(theirs, block.id), BadRequestError);
  let task = await dbClient.task.findUniqueOrThrow({ where: { id: taskId } });
  assert.deepEqual([task.doneMin, task.status], [120, 'Done']);

  await blocks.undo(mine, block.id);
  task = await dbClient.task.findUniqueOrThrow({ where: { id: taskId } });
  assert.deepEqual([task.doneMin, task.status], [0, 'Open']);
  assert.equal(await dbClient.block.count({ where: { userId: mine } }), 0);
});

test("the record of a skipped block outlives its task, and is no one else's", async () => {
  const userId = await makeUser();
  const other = await makeUser();
  const taskId = await addTask(userId, 'Dropped', 60);
  await plan.planNow(userId, NOW, []);
  const block = await dbClient.block.findFirstOrThrow({ where: { userId } });
  await blocks.skip(userId, block.id, NOW);

  await dbClient.task.delete({ where: { id: taskId } });
  const kept = await dbClient.blockOutcome.findMany({ where: { userId } });
  assert.deepEqual(
    kept.map((o) => [o.kind, o.title, o.taskId]),
    [['Skipped', 'Dropped', null]]
  );
  assert.equal(
    await dbClient.blockOutcome.count({ where: { userId: other } }),
    0
  );
});
