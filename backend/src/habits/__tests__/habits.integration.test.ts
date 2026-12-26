// Habits against a real database with a controlled clock.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Block } from '@prisma/client';
import { DateTime } from 'luxon';
import { at, cleanUp, makeUser, ZONE } from '../../__tests__/helpers.js';
import BlocksService from '../../blocks/service.js';
import type { Hours } from '../../hours/hours.js';
import PlanService from '../../plan/service.js';
import { BadRequestError, NotFoundError } from '../../utils/errors/index.js';
import dbClient from '../../utils/prisma.js';
import HabitsService from '../service.js';

const hm = (ms: number | Date) =>
  DateTime.fromMillis(Number(ms), { zone: ZONE }).toFormat('ccc d HH:mm');

// Every day has a morning and an evening.
const day = [
  { start: '09:00', end: '12:00', name: null },
  { start: '19:00', end: '21:00', name: null },
];
const HOURS: Hours = {
  weekly: {
    '1': day,
    '2': day,
    '3': day,
    '4': day,
    '5': day,
    '6': day,
    '7': day,
  },
  overrides: {},
};

const base = {
  priority: 2,
  sessionMin: 30,
  daysPerWeek: 3,
  weeklyMin: 300,
  minChunkMin: 30,
  maxPerDayMin: null,
  blocks: [] as string[],
  tags: [] as string[],
  days: [] as number[],
  timeFrom: null as string | null,
  timeTo: null as string | null,
};

const habits = new HabitsService();
const plan = new PlanService();
const blocksService = new BlocksService();

const create = async (userId: string, input: object, now: number) =>
  (await habits.create(userId, input, now)).id;
const blocks = async (habitId: string, status?: 'planned' | 'done') =>
  (
    await dbClient.block.findMany({
      where: { task: { habitId } },
      orderBy: { start: 'asc' },
    })
  ).filter((b) => !status || b.status.toLowerCase() === status);
const show = (bs: Block[]) =>
  bs.map((b) => `${hm(b.start)}-${hm(b.end).split(' ')[2]}`);
const occurrences = (habitId: string) =>
  dbClient.task.findMany({
    where: { habitId },
    orderBy: { periodStart: 'asc' },
  });
/** A one-off task that was made before anything else. */
const earlyTask = async (
  userId: string,
  title: string,
  priority: number,
  durationMin: number,
  minChunkMin: number
) =>
  (
    await dbClient.task.create({
      data: {
        userId,
        title,
        priority,
        durationMin,
        minChunkMin,
        createdAt: new Date(1),
      },
    })
  ).id;

after(cleanUp);

test('a daily habit is planned every day, retried the same day, and lapses at midnight', async () => {
  const userId = await makeUser(HOURS);
  const id = await create(
    userId,
    { ...base, title: 'Stretch', kind: 'daily' },
    at('2026-12-07T08:00')
  );
  await plan.planNow(userId, at('2026-12-07T08:00'), []);
  const planned = show(await blocks(id));
  assert.equal(planned.length, 14); // one per day across the 14-day horizon
  assert.deepEqual(planned.slice(0, 3), [
    'Mon 7 09:00-09:30',
    'Tue 8 09:00-09:30',
    'Wed 9 09:00-09:30',
  ]);

  // Missed this morning: planned again today, and tomorrow's is untouched.
  await plan.planNow(userId, at('2026-12-07T09:50'), []);
  assert.deepEqual(show(await blocks(id)).slice(0, 2), [
    'Mon 7 09:50-10:20',
    'Tue 8 09:00-09:30',
  ]);

  // Missed all day: Monday lapses instead of carrying over; Tuesday still stands alone.
  await plan.planNow(userId, at('2026-12-07T22:00'), []);
  await plan.planNow(userId, at('2026-12-08T00:20'), []);
  const [mon, tue] = await occurrences(id);
  assert.equal(mon.status, 'Lapsed');
  assert.equal(tue.status, 'Open');
  assert.deepEqual(show(await blocks(id)).slice(0, 2), [
    'Tue 8 09:00-09:30',
    'Wed 9 09:00-09:30',
  ]);
});

test('days a week: one sitting a day, on separate days', async () => {
  const userId = await makeUser(HOURS);
  const id = await create(
    userId,
    { ...base, title: 'Gym', kind: 'days', sessionMin: 60, daysPerWeek: 3 },
    at('2026-12-07T08:00')
  );
  await plan.planNow(userId, at('2026-12-07T08:00'), []);
  assert.deepEqual(show(await blocks(id)), [
    'Mon 7 09:00-10:00',
    'Tue 8 09:00-10:00',
    'Wed 9 09:00-10:00',
    'Mon 14 09:00-10:00',
    'Tue 15 09:00-10:00',
    'Wed 16 09:00-10:00',
  ]);

  // Monday done: no second sitting on Monday, the other two stay put.
  await blocksService.complete(
    userId,
    (await blocks(id))[0].id,
    at('2026-12-07T10:00')
  );
  await plan.planNow(userId, at('2026-12-07T10:00'), []);
  assert.deepEqual(show(await blocks(id, 'planned')).slice(0, 2), [
    'Tue 8 09:00-10:00',
    'Wed 9 09:00-10:00',
  ]);
  assert.equal((await occurrences(id))[0].doneMin, 60);

  // Tuesday goes by unmarked: it is tried again that evening, never doubled up on Wednesday.
  await plan.planNow(userId, at('2026-12-08T12:30'), []);
  assert.deepEqual(show(await blocks(id, 'planned')).slice(0, 2), [
    'Tue 8 19:00-20:00',
    'Wed 9 09:00-10:00',
  ]);

  // Finishing all three completes the week.
  await blocksService.complete(
    userId,
    (await blocks(id, 'planned'))[0].id,
    at('2026-12-08T20:00')
  );
  await plan.planNow(userId, at('2026-12-09T10:00'), []);
  await blocksService.complete(
    userId,
    (await blocks(id, 'planned'))[0].id,
    at('2026-12-09T10:00')
  );
  await plan.planNow(userId, at('2026-12-09T10:05'), []);
  assert.equal((await occurrences(id))[0].status, 'Done');
  // Next week is planned as usual (and the horizon has moved on to show the week after).
  assert.deepEqual(show(await blocks(id, 'planned')).slice(0, 3), [
    'Mon 14 09:00-10:00',
    'Tue 15 09:00-10:00',
    'Wed 16 09:00-10:00',
  ]);
});

test("a sitting marked done ahead of time still counts as that day's", async () => {
  const userId = await makeUser(HOURS);
  const id = await create(
    userId,
    { ...base, title: 'Gym', kind: 'days', sessionMin: 60, daysPerWeek: 3 },
    at('2026-12-07T08:00')
  );
  await plan.planNow(userId, at('2026-12-07T08:00'), []);
  // 08:30, before the 09:00 block starts: "Done already".
  await blocksService.complete(
    userId,
    (await blocks(id))[0].id,
    at('2026-12-07T08:30')
  );
  await plan.planNow(userId, at('2026-12-07T08:30'), []);
  assert.deepEqual(show(await blocks(id, 'done')), ['Mon 7 07:30-08:30']); // logged as just finished
  assert.deepEqual(show(await blocks(id, 'planned')).slice(0, 2), [
    'Tue 8 09:00-10:00',
    'Wed 9 09:00-10:00',
  ]);
});

test('hours a week respects the daily limit and reports progress', async () => {
  const userId = await makeUser(HOURS);
  const id = await create(
    userId,
    {
      ...base,
      title: 'Spanish',
      kind: 'hours',
      weeklyMin: 300,
      minChunkMin: 30,
      maxPerDayMin: 90,
    },
    at('2026-12-07T08:00')
  );
  const info = await plan.planNow(userId, at('2026-12-07T08:00'), []);
  assert.deepEqual(show(await blocks(id)).slice(0, 4), [
    'Mon 7 09:00-10:30',
    'Tue 8 09:00-10:30',
    'Wed 9 09:00-10:30',
    'Thu 10 09:00-09:30',
  ]);

  await blocksService.complete(
    userId,
    (await blocks(id))[0].id,
    at('2026-12-07T10:30')
  );
  await plan.planNow(userId, at('2026-12-07T10:30'), []);
  // 90 minutes are in for today, so nothing more lands on Monday.
  assert.equal(show(await blocks(id, 'planned'))[0], 'Tue 8 09:00-10:30');
  const progress = await habits.progress(
    userId,
    [{ id }],
    at('2026-12-07T10:30'),
    ZONE,
    new Map(info.unscheduled.map((u) => [u.taskId, u.minutes]))
  );
  const p = progress.get(id)!;
  assert.deepEqual(
    {
      done: p.weekDoneMin,
      target: p.weekTargetMin,
      current: p.current,
      next: hm(p.nextStart!),
    },
    { done: 90, target: 300, current: 'open', next: 'Tue 8 09:00' }
  );
});

test('a weekly habit started late in the week asks for a share of that week', async () => {
  const userId = await makeUser(HOURS);
  const gym = await create(
    userId,
    { ...base, title: 'Gym', kind: 'days', sessionMin: 60, daysPerWeek: 3 },
    at('2026-12-11T08:00')
  );
  const spanish = await create(
    userId,
    { ...base, title: 'Spanish', kind: 'hours', weeklyMin: 300 },
    at('2026-12-11T08:00')
  );
  await plan.planNow(userId, at('2026-12-11T08:00'), []); // a Friday: 3 of 7 days left
  assert.deepEqual(
    (await occurrences(gym)).map((t) => t.durationMin),
    [60, 180, 180]
  );
  assert.deepEqual(
    (await occurrences(spanish)).map((t) => t.durationMin),
    [130, 300, 300]
  );
});

test('habits rank against tasks by priority, and edits carry to open occurrences', async () => {
  const userId = await makeUser(HOURS);
  const id = await create(
    userId,
    { ...base, title: 'Read', kind: 'daily', priority: 2 },
    at('2026-12-07T08:00')
  );
  await earlyTask(userId, 'Urgent', 1, 60, 60);
  await plan.planNow(userId, at('2026-12-07T08:00'), []);
  assert.equal(show(await blocks(id))[0], 'Mon 7 10:00-10:30'); // the priority 1 task took 09:00

  await habits.update(userId, id, {
    title: 'Read a book',
    priority: 1,
    sessionMin: 45,
  });
  await plan.planNow(userId, at('2026-12-07T08:05'), []);
  const first = (await occurrences(id))[0];
  assert.deepEqual(
    [first.title, first.priority, first.durationMin],
    ['Read a book', 1, 45]
  );
  assert.equal(show(await blocks(id))[0], 'Mon 7 09:00-09:45'); // same priority now, and it has a deadline

  await assert.rejects(
    habits.update(userId, id, { kind: 'hours' }),
    /can't be changed/
  );
});

test('pausing clears the plan, resuming restores it, deleting keeps finished work', async () => {
  const userId = await makeUser(HOURS);
  const id = await create(
    userId,
    { ...base, title: 'Stretch', kind: 'daily' },
    at('2026-12-07T08:00')
  );
  await plan.planNow(userId, at('2026-12-07T08:00'), []);
  await blocksService.complete(
    userId,
    (await blocks(id))[0].id,
    at('2026-12-07T09:30')
  );
  await plan.planNow(userId, at('2026-12-07T09:30'), []);

  await habits.setActive(userId, id, false, at('2026-12-07T09:35'));
  await plan.planNow(userId, at('2026-12-07T09:35'), []);
  assert.deepEqual(show(await blocks(id, 'planned')), []);
  assert.equal((await occurrences(id)).length, 1); // Monday's finished one remains

  await habits.setActive(userId, id, true, at('2026-12-07T09:40'));
  await plan.planNow(userId, at('2026-12-07T09:40'), []);
  assert.equal(show(await blocks(id, 'planned')).length, 13); // Tuesday onward; Monday is already done

  await habits.delete(userId, id, at('2026-12-07T09:45'));
  await plan.planNow(userId, at('2026-12-07T09:45'), []);
  assert.deepEqual(show(await blocks(id, 'planned')), []);
  assert.deepEqual(
    (await occurrences(id)).map((t) => t.status),
    ['Done']
  );
  // The finished occurrence still belongs to its habit, so it stays off the
  // Tasks tab, and the habit itself is gone from every list.
  assert.equal((await occurrences(id))[0].habitId, id);
  assert.deepEqual(await habits.list(userId), []);
  await assert.rejects(habits.get(userId, id), /Habit not found/);
});

test('a habit kept to certain days and a set time lands exactly there, even outside working hours', async () => {
  // Hours are 09:00-12:00 and 19:00-21:00. The gym slot is 07:00-08:30, before them.
  const userId = await makeUser(HOURS);
  const id = await create(
    userId,
    {
      ...base,
      title: 'Gym',
      kind: 'days',
      sessionMin: 60,
      daysPerWeek: 3,
      days: [1, 3, 5],
      timeFrom: '07:00',
      timeTo: '08:30',
    },
    at('2026-12-07T06:00')
  );
  await plan.planNow(userId, at('2026-12-07T06:00'), []);
  assert.deepEqual(show(await blocks(id)).slice(0, 4), [
    'Mon 7 07:00-08:00',
    'Wed 9 07:00-08:00',
    'Fri 11 07:00-08:00',
    'Mon 14 07:00-08:00',
  ]);

  // A calendar event over part of the slot pushes it later inside the slot, or off that day.
  await plan.planNow(userId, at('2026-12-07T06:05'), [
    { start: at('2026-12-07T06:30'), end: at('2026-12-07T07:20') }, // leaves 07:20-08:30: still fits
    { start: at('2026-12-09T07:30'), end: at('2026-12-09T08:30') }, // leaves 07:00-07:30: too short
  ]);
  assert.deepEqual(show(await blocks(id)).slice(0, 2), [
    'Mon 7 07:20-08:20',
    'Fri 11 07:00-08:00',
  ]);
});

test('a set time inside working hours takes that time away from other work', async () => {
  const userId = await makeUser(HOURS);
  const review = await create(
    userId,
    {
      ...base,
      title: 'Weekly review',
      kind: 'days',
      sessionMin: 45,
      daysPerWeek: 1,
      days: [5],
      timeFrom: '11:15',
      timeTo: '12:00',
      priority: 1,
    },
    at('2026-12-07T08:00')
  );
  const taskId = await earlyTask(userId, 'Big', 2, 1500, 60);
  await plan.planNow(userId, at('2026-12-07T08:00'), []);
  assert.deepEqual(show(await blocks(review)).slice(0, 1), [
    'Fri 11 11:15-12:00',
  ]);
  const friday = show(
    await dbClient.block.findMany({
      where: { taskId },
      orderBy: { start: 'asc' },
    })
  ).filter((b) => b.startsWith('Fri 11'));
  assert.equal(friday[0], 'Fri 11 09:00-11:15'); // the other work stops where the review starts
});

test('days without a set time keep the habit to those days within working hours', async () => {
  const userId = await makeUser(HOURS);
  const daily = await create(
    userId,
    { ...base, title: 'Journal', kind: 'daily', days: [6, 7] },
    at('2026-12-07T08:00')
  );
  const hours = await create(
    userId,
    {
      ...base,
      title: 'Spanish',
      kind: 'hours',
      weeklyMin: 180,
      minChunkMin: 30,
      maxPerDayMin: 90,
      days: [2, 4],
    },
    at('2026-12-07T08:00')
  );
  await plan.planNow(userId, at('2026-12-07T08:00'), []);
  assert.deepEqual(show(await blocks(daily)).slice(0, 3), [
    'Sat 12 09:00-09:30',
    'Sun 13 09:00-09:30',
    'Sat 19 09:00-09:30',
  ]);
  assert.equal((await occurrences(daily)).length, 4); // weekends only: no rows for weekdays
  assert.deepEqual(show(await blocks(hours)).slice(0, 2), [
    'Tue 8 09:00-10:30',
    'Thu 10 09:00-10:30',
  ]);
});

test("a weekly habit's first week is shared out over the days it can still be done on", async () => {
  // Created Thursday. Its days are Mon, Wed, Fri: one of three is left.
  const userId = await makeUser(HOURS);
  const gym = await create(
    userId,
    {
      ...base,
      title: 'Gym',
      kind: 'days',
      sessionMin: 60,
      daysPerWeek: 3,
      days: [1, 3, 5],
    },
    at('2026-12-10T08:00')
  );
  await plan.planNow(userId, at('2026-12-10T08:00'), []);
  assert.deepEqual(
    (await occurrences(gym)).map((t) => t.durationMin),
    [60, 180, 180]
  );
});

test("a habit's tags are carried by its occurrences, and edits reach the open ones", async () => {
  const userId = await makeUser(HOURS);
  const id = await create(
    userId,
    {
      ...base,
      title: 'LeetCode',
      kind: 'daily',
      tags: ['interview prep', 'job'],
    },
    at('2026-12-07T08:00')
  );
  await plan.planNow(userId, at('2026-12-07T08:00'), []);
  assert.deepEqual((await occurrences(id))[0].tags, ['interview prep', 'job']);

  // Finish Monday's, then retag the habit: the finished one keeps what it had.
  await blocksService.complete(
    userId,
    (await blocks(id))[0].id,
    at('2026-12-07T09:30')
  );
  await habits.update(userId, id, { tags: ['Prep', ' prep ', '#Job'] });
  await plan.planNow(userId, at('2026-12-07T09:35'), []);
  const rows = await occurrences(id);
  assert.deepEqual(
    [rows[0].status, rows[0].tags],
    ['Done', ['interview prep', 'job']]
  );
  assert.deepEqual(rows[1].tags, ['job', 'prep']);
  // The calendar event shows tags, so the change is queued for Google.
  assert.equal((await blocks(id, 'planned'))[0].synced, false);

  await habits.update(userId, id, { tags: [] });
  await plan.planNow(userId, at('2026-12-07T09:40'), []);
  assert.deepEqual((await occurrences(id))[1].tags, []);
});

test('an occurrence that has not changed is left alone, so its events stay synced', async () => {
  const userId = await makeUser(HOURS);
  const id = await create(
    userId,
    { ...base, title: 'Stretch', kind: 'daily' },
    at('2026-12-07T08:00')
  );
  await plan.planNow(userId, at('2026-12-07T08:00'), []);
  await dbClient.block.updateMany({
    where: { userId },
    data: { synced: true },
  });
  await plan.planNow(userId, at('2026-12-07T08:05'), []);
  assert.ok((await blocks(id)).every((b) => b.synced));
});

const minutesOf = (bs: Block[]) =>
  bs.reduce((sum, b) => sum + (b.end.getTime() - b.start.getTime()) / 60000, 0);
const progressOf = async (userId: string, id: string, now: number) =>
  (await habits.progress(userId, [{ id }], now, ZONE, new Map())).get(id)!;

test('time logged on an hours habit counts toward the week, and can pass it', async () => {
  const userId = await makeUser(HOURS);
  const now = at('2026-12-07T08:00');
  const id = await create(
    userId,
    { ...base, title: 'Leetcode', kind: 'hours', weeklyMin: 300 },
    now
  );
  await plan.planNow(userId, now, []);
  const week = (await occurrences(id))[0];
  const planned = async () =>
    (await blocks(id, 'planned')).filter((b) => b.taskId === week.id);
  assert.equal(minutesOf(await planned()), 300);

  // Two hours done off the plan: that much less is left to plan this week.
  await habits.log(userId, id, { minutes: 120 }, now);
  await plan.planNow(userId, now, []);
  assert.equal(minutesOf(await planned()), 180);
  let p = await progressOf(userId, id, now);
  assert.deepEqual(
    [p.weekDoneMin, p.weekTargetMin, p.current],
    [120, 300, 'open']
  );

  // Past the week's five hours: the week is done and nothing more is planned.
  await habits.log(userId, id, { minutes: 240 }, now);
  await plan.planNow(userId, now, []);
  assert.equal((await planned()).length, 0);
  p = await progressOf(userId, id, now);
  assert.deepEqual(
    [p.weekDoneMin, p.weekTargetMin, p.current],
    [360, 300, 'done']
  );

  // A finished week still takes more.
  await habits.log(userId, id, { minutes: 30 }, now);
  const after = (await occurrences(id))[0];
  assert.deepEqual([after.doneMin, after.status], [390, 'Done']);
  assert.deepEqual(
    (await blocks(id, 'done')).map((b) => b.creditMin),
    [240, 120, 30]
  );
});

test('a session logged today uses up today for an "x days a week" habit', async () => {
  const userId = await makeUser(HOURS);
  const now = at('2026-12-07T08:00');
  const id = await create(
    userId,
    { ...base, title: 'Gym', kind: 'days', sessionMin: 60, daysPerWeek: 3 },
    now
  );
  await plan.planNow(userId, now, []);
  assert.equal(show(await blocks(id, 'planned'))[0], 'Mon 7 09:00-10:00');

  await habits.log(userId, id, { minutes: 60 }, now);
  await plan.planNow(userId, now, []);
  // One of the three days is in, and it was today: the other two move on.
  assert.deepEqual(show(await blocks(id, 'planned')).slice(0, 2), [
    'Tue 8 09:00-10:00',
    'Wed 9 09:00-10:00',
  ]);
  const p = await progressOf(userId, id, now);
  assert.deepEqual([p.weekDoneMin, p.weekTargetMin], [60, 180]);
});

test('a daily habit logged on a day off keeps the work, and a day counts once', async () => {
  const userId = await makeUser(HOURS);
  // A Saturday, for a habit kept to weekdays.
  const now = at('2026-12-12T08:00');
  const id = await create(
    userId,
    { ...base, title: 'Stretch', kind: 'daily', days: [1, 2, 3, 4, 5] },
    now
  );
  await plan.planNow(userId, now, []);
  const today = { habitId: id, periodStart: new Date(at('2026-12-12T00:00')) };
  assert.equal(await dbClient.task.count({ where: today }), 0);

  await habits.log(userId, id, { minutes: 30 }, now);
  await habits.log(userId, id, { minutes: 30 }, now);
  await plan.planNow(userId, now, []);
  const row = await dbClient.task.findFirstOrThrow({ where: today });
  assert.deepEqual([row.status, row.durationMin, row.doneMin], ['Done', 0, 60]);
  // Nothing is planned for today because of it.
  assert.equal(show(await blocks(id, 'planned'))[0], 'Mon 14 09:00-09:30');
  const p = await progressOf(userId, id, now);
  assert.deepEqual(
    [p.weekDoneMin, p.weekTargetMin, p.current],
    [30, 0, 'done']
  );

  // Taking both back leaves no trace of the day.
  for (const b of await blocks(id, 'done')) {
    await blocksService.undo(userId, b.id);
  }
  assert.equal(await dbClient.task.count({ where: today }), 0);
  assert.equal((await blocks(id, 'done')).length, 0);
});

test("a paused habit, or someone else's, takes no logged time", async () => {
  const mine = await makeUser(HOURS);
  const theirs = await makeUser(HOURS);
  const now = at('2026-12-07T08:00');
  const id = await create(
    mine,
    { ...base, title: 'Stretch', kind: 'daily' },
    now
  );
  await plan.planNow(mine, now, []);

  await assert.rejects(
    habits.log(theirs, id, { minutes: 30 }, now),
    NotFoundError
  );
  await assert.rejects(
    habits.log(mine, id, { minutes: 0 }, now),
    BadRequestError
  );
  await habits.setActive(mine, id, false, now);
  await assert.rejects(
    habits.log(mine, id, { minutes: 30 }, now),
    (e: Error) => e instanceof BadRequestError && /paused/.test(e.message)
  );
  assert.equal((await blocks(id, 'done')).length, 0);
});

test("a habit's notes are carried by its occurrences, and edits reach the open ones", async () => {
  const userId = await makeUser(HOURS);
  const id = await create(
    userId,
    { ...base, title: 'Job hunt', kind: 'daily', notes: 'Referrals first.' },
    at('2026-12-07T08:00')
  );
  await plan.planNow(userId, at('2026-12-07T08:00'), []);
  assert.equal((await occurrences(id))[0].notes, 'Referrals first.');

  // An edit that says nothing about notes keeps them.
  await habits.update(userId, id, { priority: 1 });
  assert.equal(
    (await dbClient.habit.findUniqueOrThrow({ where: { id } })).notes,
    'Referrals first.'
  );

  // Finish Monday's, then rewrite the notes: the finished one keeps what it had.
  await blocksService.complete(
    userId,
    (await blocks(id))[0].id,
    at('2026-12-07T09:30')
  );
  await habits.update(userId, id, { notes: 'Then recruiters.' });
  await plan.planNow(userId, at('2026-12-07T09:35'), []);
  const rows = await occurrences(id);
  assert.deepEqual(
    [rows[0].status, rows[0].notes, rows[1].notes],
    ['Done', 'Referrals first.', 'Then recruiters.']
  );
  // The calendar event shows notes, so the change is queued for Google.
  assert.equal((await blocks(id, 'planned'))[0].synced, false);
});
