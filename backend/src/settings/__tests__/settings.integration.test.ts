import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addTask,
  at,
  cleanUp,
  makeUser,
  ZONE,
} from '../../__tests__/helpers.js';
import PlanService from '../../plan/service.js';
import { BadRequestError } from '../../utils/errors/index.js';
import dbClient from '../../utils/prisma.js';
import SettingsService from '../service.js';

const settings = new SettingsService();
const NOW = at('2026-12-07T08:00');

after(cleanUp);

test("saving settings changes only that user's settings and calendar events", async () => {
  const mine = await makeUser();
  const theirs = await makeUser();
  await addTask(mine, 'Mine', 60);
  await addTask(theirs, 'Theirs', 60);
  const plan = new PlanService();
  await plan.planNow(mine, NOW, []);
  await plan.planNow(theirs, NOW, []);
  await dbClient.block.updateMany({
    where: { userId: { in: [mine, theirs] } },
    data: { synced: true },
  });

  await settings.update(mine, {
    zone: 'Europe/Madrid',
    graceMin: 30,
    horizonDays: 7,
    bufferMin: 10,
    reminderMin: null, // no alert
    busyCalendars: ['primary', 'work@example.com'],
    deadlineCushionHours: 0,
  });
  assert.deepEqual(await settings.get(mine), {
    zone: 'Europe/Madrid',
    zoneConfirmed: true,
    graceMin: 30,
    horizonDays: 7,
    bufferMin: 10,
    reminderMin: null,
    busyCalendars: ['primary', 'work@example.com'],
    deadlineCushionHours: 0,
    morningAt: '07:30',
    eveningAt: 'work',
    weekAt: '17:00',
    alerts: true,
  });
  assert.deepEqual(await settings.get(theirs), {
    zone: ZONE,
    zoneConfirmed: false,
    graceMin: 15,
    horizonDays: 14,
    bufferMin: 0,
    reminderMin: 0,
    busyCalendars: ['primary'],
    deadlineCushionHours: 24,
    morningAt: '07:30',
    eveningAt: 'work',
    weekAt: '17:00',
    alerts: true,
  });

  // The alert is part of each event, so my planned blocks need pushing again. Theirs do not.
  const synced = async (userId: string) =>
    (await dbClient.block.findFirstOrThrow({ where: { userId } })).synced;
  assert.deepEqual([await synced(mine), await synced(theirs)], [false, true]);
});

test('a setting left out keeps its value, and a bad one is refused', async () => {
  const userId = await makeUser();
  await settings.update(userId, { bufferMin: 5 });
  const s = await settings.get(userId);
  assert.deepEqual(
    [s.bufferMin, s.graceMin, s.reminderMin, s.zone],
    [5, 15, 0, ZONE]
  );
  // The zone is still the server's guess until a zone is saved from the app.
  assert.equal(s.zoneConfirmed, false);
  await settings.update(userId, { zone: ZONE });
  assert.equal((await settings.get(userId)).zoneConfirmed, true);

  await assert.rejects(
    settings.update(userId, { zone: 'Mars/Olympus' }),
    (e: Error) =>
      e instanceof BadRequestError && /not a time zone name/.test(e.message)
  );
  await assert.rejects(
    settings.update(userId, { horizonDays: 0 }),
    /Days ahead must be a whole number from 1 to 60/
  );
  assert.equal((await settings.get(userId)).horizonDays, 14);
});
