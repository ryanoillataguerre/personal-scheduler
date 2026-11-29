import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { at, cleanUp, makeUser, ZONE } from '../../__tests__/helpers.js';
import PlanService from '../../plan/service.js';
import { NotFoundError } from '../../utils/errors/index.js';
import dbClient from '../../utils/prisma.js';
import HabitsService from '../service.js';

const habits = new HabitsService();
const plan = new PlanService();
const NOW = at('2026-12-07T08:00');

after(cleanUp);

test("another user's habit cannot be seen, changed, paused or deleted", async () => {
  const mine = await makeUser();
  const theirs = await makeUser();
  const habit = await habits.create(
    mine,
    { title: 'Stretch', kind: 'daily', sessionMin: 30 },
    NOW
  );
  await plan.planNow(mine, NOW, []);
  const planned = await dbClient.block.count({ where: { userId: mine } });
  assert.equal(planned, 10); // weekdays only, with the default hours

  assert.deepEqual(await habits.list(theirs), []);
  await assert.rejects(habits.get(theirs, habit.id), NotFoundError);
  await assert.rejects(
    habits.update(theirs, habit.id, { title: 'Taken over' }),
    NotFoundError
  );
  await assert.rejects(
    habits.setActive(theirs, habit.id, false, NOW),
    NotFoundError
  );
  await assert.rejects(habits.delete(theirs, habit.id, NOW), NotFoundError);

  // Planning for the other user makes nothing out of my habit.
  await plan.planNow(theirs, NOW, []);
  assert.equal(await dbClient.task.count({ where: { userId: theirs } }), 0);
  assert.equal(await dbClient.block.count({ where: { userId: theirs } }), 0);

  // Nor can they read its progress by guessing its id.
  const progress = await habits.progress(theirs, [habit], NOW, ZONE, new Map());
  assert.deepEqual(progress.get(habit.id), {
    weekDoneMin: 0,
    weekTargetMin: 0,
    nextStart: null,
    current: 'none',
    noRoomMin: 0,
  });

  const still = await habits.get(mine, habit.id);
  assert.deepEqual(
    [still.title, still.active, still.deletedAt],
    ['Stretch', true, null]
  );
  assert.equal(
    await dbClient.block.count({ where: { userId: mine } }),
    planned
  );
});
