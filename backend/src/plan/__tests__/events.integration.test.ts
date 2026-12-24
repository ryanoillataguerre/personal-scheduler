// Tasks with a set time (events), and previewing a change to the plan.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { DateTime } from 'luxon';
import {
  addTask,
  at,
  cleanUp,
  makeUser,
  signIn,
  startApi,
  ZONE,
  type Api,
} from '../../__tests__/helpers.js';
import type { Hours } from '../../hours/hours.js';
import ReviewService from '../../review/service.js';
import TasksService from '../../tasks/service.js';
import dbClient from '../../utils/prisma.js';
import PlanService from '../service.js';

const nine = [{ start: '09:00', end: '12:00', name: null }];
const HOURS: Hours = {
  weekly: {
    '1': nine,
    '2': nine,
    '3': [],
    '4': [],
    '5': [],
    '6': [],
    '7': [],
  },
  overrides: {},
};
const plan = new PlanService();
const tasks = new TasksService();
const hm = (d: Date | number) =>
  DateTime.fromMillis(Number(d), { zone: ZONE }).toFormat('ccc HH:mm');
const blocks = async (userId: string) =>
  (
    await dbClient.block.findMany({
      where: { userId },
      orderBy: { start: 'asc' },
      include: { task: true },
    })
  ).map((b) => `${b.task.title} ${hm(b.start)}-${hm(b.end).slice(4)}`);
const event = (title: string, fixedAt: string, durationMin = 60) => ({
  title,
  fixedAt,
  durationMin,
  dueDate: '2026-12-01',
});
const MONDAY = at('2026-12-07T08:00');

let api: Api;
before(async () => {
  api = await startApi();
});
after(async () => {
  await api.close();
  await cleanUp();
});

test('an event stays at its time and work goes around it', async () => {
  const userId = await makeUser(HOURS);
  await addTask(userId, 'Deck', 120);
  const e = await tasks.create(userId, event('Dentist', '2026-12-07T10:00'));
  assert.equal(e.dueDate, null);
  await plan.planNow(userId, MONDAY, []);
  assert.deepEqual(await blocks(userId), [
    'Deck Mon 09:00-10:00',
    'Dentist Mon 10:00-11:00',
    'Deck Mon 11:00-12:00',
  ]);
});

test('moving an event keeps its block and its calendar event', async () => {
  const userId = await makeUser(HOURS);
  const e = await tasks.create(userId, event('Call', '2026-12-07T10:00', 30));
  await plan.planNow(userId, MONDAY, []);
  await dbClient.block.updateMany({
    where: { userId },
    data: { eventId: 'g1', synced: true },
  });
  await tasks.update(userId, e.id, { fixedAt: '2026-12-08T18:15' });
  await plan.planNow(userId, MONDAY, []);
  assert.deepEqual(await blocks(userId), ['Call Tue 18:15-18:45']);
  const [b] = await dbClient.block.findMany({ where: { userId } });
  assert.equal(b.eventId, 'g1');
  assert.equal(b.synced, false);
});

test('an event that passes is closed, not missed, and is not counted as work', async () => {
  const userId = await makeUser(HOURS);
  const e = await tasks.create(userId, event('Lunch', '2026-12-07T12:00'));
  await plan.planNow(userId, MONDAY, []);
  const info = await plan.planNow(userId, at('2026-12-07T15:00'), []);
  assert.equal(info.lastMissed, null);
  const after = await tasks.get(userId, e.id);
  assert.equal(after.status, 'Done');
  assert.equal(after.missedCount, 0);
  assert.deepEqual(await blocks(userId), ['Lunch Mon 12:00-13:00']);
  const review = await new ReviewService().get(userId, at('2026-12-07T15:00'));
  assert.equal(review.today.doneMin, 0);
  assert.equal(review.weeks[0].tasksDone, 0);
});

test('an event can become a task, and a split task an event', async () => {
  const userId = await makeUser(HOURS);
  const t = await tasks.create(userId, { title: 'Read', durationMin: 240 });
  await plan.planNow(userId, MONDAY, []);
  assert.equal((await blocks(userId)).length, 2);
  await tasks.update(userId, t.id, { fixedAt: '2026-12-07T09:00' });
  await plan.planNow(userId, MONDAY, []);
  assert.deepEqual(await blocks(userId), ['Read Mon 09:00-13:00']);
  await tasks.update(userId, t.id, { fixedAt: null, durationMin: 60 });
  await plan.planNow(userId, MONDAY, []);
  assert.deepEqual(await blocks(userId), ['Read Mon 09:00-10:00']);
});

test('a preview shows the plan with the change in it and saves nothing', async () => {
  const userId = await makeUser(HOURS);
  const id = await addTask(userId, 'Deck', 60);
  await plan.planNow(userId, MONDAY, []);
  const before = await dbClient.block.findMany({ where: { userId } });

  const added = await plan.preview(
    userId,
    { title: 'Urgent', durationMin: 60, priority: 1 },
    undefined,
    MONDAY
  );
  assert.equal(added.task.title, 'Urgent');
  assert.deepEqual(
    added.blocks.map((b) => [b.taskId === id, hm(b.start)]),
    [
      [false, 'Mon 09:00'],
      [true, 'Mon 10:00'],
    ]
  );

  const changed = await plan.preview(userId, { durationMin: 90 }, id, MONDAY);
  assert.equal(hm(changed.blocks[0].end), 'Mon 10:30');

  assert.equal(await dbClient.task.count({ where: { userId } }), 1);
  assert.deepEqual(
    await dbClient.block.findMany({ where: { userId } }),
    before
  );
  assert.equal((await tasks.get(userId, id)).durationMin, 60);
});

test("a preview over HTTP checks its input and never reaches another user's task", async () => {
  const mine = await makeUser(HOURS);
  const theirs = await makeUser(HOURS);
  const id = await addTask(theirs, 'Secret', 60);
  const { Authorization } = await signIn(mine);
  const call = (body: unknown) =>
    api.call('POST', '/plan/preview', { headers: { Authorization }, body });
  assert.equal((await call({ task: { title: '' } })).status, 400);
  assert.equal((await call({ id: 'x', task: {} })).status, 400);
  assert.equal((await call({ id, task: { title: 'Hi' } })).status, 404);
  const ok = await call({ task: { title: 'Hi', durationMin: 30 } });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.data.task.title, 'Hi');
  assert.equal(await dbClient.task.count({ where: { userId: mine } }), 0);
});
