// The server is a home machine: it sleeps, updates and loses power. What
// ended meanwhile could not be marked, and is asked about, not held against you.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { addTask, at, cleanUp, makeUser } from '../../__tests__/helpers.js';
import BlocksService from '../../blocks/service.js';
import type { Hours } from '../../hours/hours.js';
import HabitsService from '../../habits/service.js';
import StateService from '../../state/service.js';
import dbClient, { toJson } from '../../utils/prisma.js';
import PlanService from '../service.js';

after(cleanUp);
const plan = new PlanService();
const morning = [{ start: '09:00', end: '12:00', name: null }];
const HOURS: Hours = {
  weekly: Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((d) => [d, morning])),
  overrides: {},
};
const outcomes = (userId: string) =>
  dbClient.blockOutcome.count({ where: { userId } });

test('what ended while the server was off waits for an answer', async () => {
  const userId = await makeUser(HOURS);
  const id = await addTask(userId, 'Taxes', 60);
  await plan.planNow(userId, at('2026-11-30T08:00'), []);
  // Off all day, and back the next morning.
  await plan.planNow(userId, at('2026-12-01T08:00'), [], true);
  const [block, ...rest] = await dbClient.block.findMany({ where: { userId } });
  assert.deepEqual([block.held, rest.length], [true, 0]); // not planned twice
  assert.equal(await outcomes(userId), 0);
  // It is on the screen, though it was yesterday's.
  const state = await new StateService().get(userId, at('2026-12-01T08:00'));
  assert.deepEqual(
    state.blocks.map((b) => [b.taskId, b.held]),
    [[id, true]]
  );
  // It goes on waiting while the server is up.
  await plan.planNow(userId, at('2026-12-01T18:00'), []);
  assert.equal(await dbClient.block.count({ where: { userId } }), 1);

  await new BlocksService().complete(userId, block.id, at('2026-12-01T18:05'));
  const task = await dbClient.task.findUniqueOrThrow({ where: { id } });
  assert.deepEqual([task.status, task.missedCount], ['Done', 0]);
});

test('without an answer for two days it counts as missed after all', async () => {
  const userId = await makeUser(HOURS);
  const id = await addTask(userId, 'Taxes', 60);
  await plan.planNow(userId, at('2026-11-30T08:00'), []);
  await plan.planNow(userId, at('2026-11-30T18:00'), [], true);
  await plan.planNow(userId, at('2026-12-02T18:00'), []);
  assert.equal(await outcomes(userId), 1);
  const blocks = await dbClient.block.findMany({ where: { taskId: id } });
  assert.deepEqual(
    blocks.map((b) => [b.start.getTime(), b.held]),
    [[at('2026-12-03T09:00'), false]]
  );
});

test("a habit's day waits too, and then lapses as it would have", async () => {
  const userId = await makeUser(HOURS);
  await new HabitsService().create(
    userId,
    { title: 'Read', kind: 'daily', sessionMin: 30 },
    at('2026-11-30T07:00')
  );
  await plan.planNow(userId, at('2026-11-30T08:00'), []);
  const info = await plan.planNow(userId, at('2026-12-01T08:00'), [], true);
  assert.deepEqual(info.unscheduled, []);
  const held = await dbClient.block.findMany({ where: { userId, held: true } });
  assert.equal(held.length, 1);
  await new BlocksService().skip(userId, held[0].id, at('2026-12-01T08:10'));
  await plan.planNow(userId, at('2026-12-01T08:11'), []);
  const task = await dbClient.task.findUniqueOrThrow({
    where: { id: held[0].taskId },
  });
  assert.equal(task.status, 'Lapsed');
});

test('a replan notices by itself that the server was off', async () => {
  const userId = await makeUser(HOURS);
  const id = await addTask(userId, 'Taxes', 60);
  const hour = 3_600_000;
  const ended = Date.now() - 2 * hour;
  await dbClient.block.create({
    data: {
      userId,
      taskId: id,
      start: new Date(ended - hour),
      end: new Date(ended),
    },
  });
  await dbClient.userSettings.update({
    where: { userId },
    data: { plan: toJson({ at: ended - hour }) },
  });
  await plan.replan(userId);
  assert.equal(
    await dbClient.block.count({ where: { userId, held: true } }),
    1
  );
  assert.equal(await outcomes(userId), 0);
});
