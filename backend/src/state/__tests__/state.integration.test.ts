import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { addTask, at, cleanUp, makeUser } from '../../__tests__/helpers.js';
import HabitsService from '../../habits/service.js';
import PlanService from '../../plan/service.js';
import UsersService from '../../users/service.js';
import dbClient from '../../utils/prisma.js';
import StateService from '../service.js';

const state = new StateService();
const plan = new PlanService();
const NOW = at('2026-12-07T08:00');

after(cleanUp);

test("a user's state holds their own data in the shape the app expects", async () => {
  const mine = await makeUser();
  const theirs = await makeUser();
  const taskId = await addTask(mine, 'Mine', 60);
  await dbClient.task.update({
    where: { id: taskId },
    data: { allowedBlocks: ['focus'], tags: ['work'], dueDate: '2026-12-11' },
  });
  const habit = await new HabitsService().create(
    mine,
    { title: 'Stretch', kind: 'daily', sessionMin: 30, days: [1] },
    NOW
  );
  await addTask(theirs, 'Theirs', 60);
  await plan.planNow(mine, NOW, []);
  await plan.planNow(theirs, NOW, []);

  const s = await state.get(mine, NOW);
  assert.equal(s.now, NOW);
  // One-off task first, then the habit's two Monday occurrences inside the horizon.
  assert.deepEqual(
    s.tasks.map((t) => [t.title, t.status, t.habitId]),
    [
      ['Mine', 'open', null],
      ['Stretch', 'open', habit.id],
      ['Stretch', 'open', habit.id],
    ]
  );
  const task = s.tasks[0];
  assert.deepEqual(
    {
      id: task.id,
      blocks: task.blocks,
      tags: task.tags,
      dueDate: task.dueDate,
      startDate: task.startDate,
      completedAt: task.completedAt,
      createdAt: typeof task.createdAt,
    },
    {
      id: taskId,
      blocks: ['focus'], // the API still calls the list "blocks"
      tags: ['work'],
      dueDate: '2026-12-11',
      startDate: null,
      completedAt: null,
      createdAt: 'number', // instants are epoch milliseconds
    }
  );
  assert.deepEqual(
    s.habits.map((h) => [h.id, h.kind, h.days, h.active, h.progress.current]),
    [[habit.id, 'daily', [1], true, 'open']]
  );
  // The habit's two Mondays are on the plan. The task is not: it is limited
  // to "focus" hours and there are none, which the plan reports by its id.
  assert.deepEqual(
    s.blocks.map((b) => [typeof b.id, b.status, b.start, b.end]),
    [
      ['string', 'planned', at('2026-12-07T09:00'), at('2026-12-07T09:30')],
      ['string', 'planned', at('2026-12-14T09:00'), at('2026-12-14T09:30')],
    ]
  );
  assert.deepEqual(s.plan.unscheduled, [{ taskId, minutes: 60, why: 'hours' }]);
  assert.equal(s.plan.at, NOW);
  assert.equal(s.settings.horizonDays, 14);
  assert.deepEqual(Object.keys(s.hours), [
    'weekly',
    'overrides',
    'types',
    'days',
  ]);
  assert.equal(s.google.connected, false);

  // Nothing of the other user's is in it.
  const theirTasks = await dbClient.task.findMany({
    where: { userId: theirs },
  });
  const ids = new Set([
    ...s.tasks.map((t) => t.id),
    ...s.blocks.map((b) => b.taskId),
  ]);
  for (const t of theirTasks) assert.ok(!ids.has(t.id));
  assert.deepEqual(
    (await state.get(theirs, NOW)).tasks.map((t) => t.title),
    ['Theirs']
  );
});

test('finished tasks stay for a week, and deleted habits are gone', async () => {
  const userId = await makeUser();
  const recent = await addTask(userId, 'Recent', 60);
  const old = await addTask(userId, 'Old', 60);
  await dbClient.task.update({
    where: { id: recent },
    data: { status: 'Done', completedAt: new Date(NOW - 6 * 86_400_000) },
  });
  await dbClient.task.update({
    where: { id: old },
    data: { status: 'Done', completedAt: new Date(NOW - 8 * 86_400_000) },
  });
  const habits = new HabitsService();
  const habit = await habits.create(
    userId,
    { title: 'Gone', kind: 'daily' },
    NOW
  );
  await habits.delete(userId, habit.id, NOW);

  const s = await state.get(userId, NOW);
  assert.deepEqual(
    s.tasks.map((t) => t.title),
    ['Recent']
  );
  assert.deepEqual(s.habits, []);
});

test('only the owner of the server sees backups', async () => {
  const email = `owner-${randomUUID()}@example.com`;
  const owner = await makeUser(undefined, email);
  const friend = await makeUser();
  const before = process.env.OWNER_EMAIL;
  process.env.OWNER_EMAIL = email;
  UsersService.forgetOwner();
  try {
    const mine = await state.get(owner, NOW);
    assert.ok(mine.backup);
    assert.deepEqual(Object.keys(mine.backup), ['last', 'keep', 'dir']);
    assert.deepEqual(mine.me, { email, displayName: null, isOwner: true });
    const theirs = await state.get(friend, NOW);
    assert.equal(theirs.backup, null);
    assert.deepEqual(theirs.me, {
      email: null,
      displayName: null,
      isOwner: false,
    });
  } finally {
    if (before === undefined) delete process.env.OWNER_EMAIL;
    else process.env.OWNER_EMAIL = before;
    UsersService.forgetOwner();
  }
});
