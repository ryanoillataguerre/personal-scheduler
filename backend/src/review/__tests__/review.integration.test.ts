import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import BlocksService from '../../blocks/service.js';
import PlanService from '../../plan/service.js';
import { addTask, at, cleanUp, makeUser } from '../../__tests__/helpers.js';
import dbClient from '../../utils/prisma.js';
import ReviewService from '../service.js';

after(cleanUp);

const plan = new PlanService();
const blocks = new BlocksService();
const review = new ReviewService();
// Monday 2026-12-07, 08:00 in Los Angeles.
const NOW = at('2026-12-07T08:00');

test('the review adds up what was done, missed and skipped, for one user only', async () => {
  const userId = await makeUser();
  const other = await makeUser();
  await addTask(userId, 'Done one', 60);
  const skippedId = await addTask(userId, 'Skipped one', 60);
  await dbClient.task.update({
    where: { id: skippedId },
    data: { tags: ['admin'] },
  });
  await addTask(other, 'Theirs', 60);
  await plan.planNow(userId, NOW, []);
  await plan.planNow(other, NOW, []);

  const mine = await dbClient.block.findMany({
    where: { userId },
    orderBy: { start: 'asc' },
  });
  // 09:00-10:00 is done in full, which finishes its task; 10:00-11:00 is skipped.
  await blocks.complete(userId, mine[0].id, at('2026-12-07T10:00'));
  await blocks.skip(userId, mine[1].id, at('2026-12-07T10:00'));
  const theirs = await dbClient.block.findFirstOrThrow({
    where: { userId: other },
  });
  await blocks.complete(other, theirs.id, at('2026-12-07T10:00'));

  const r = await review.get(userId, at('2026-12-07T17:00'));
  assert.equal(r.today.doneMin, 60);
  assert.deepEqual(
    r.today.items.map((i) => [i.title, i.minutes]),
    [['Done one', 60]]
  );
  assert.deepEqual(
    r.today.outcomes.map((o) => [o.title, o.kind, o.taskId]),
    [['Skipped one', 'skipped', skippedId]]
  );
  const week = r.weeks[0];
  assert.deepEqual(
    [week.start, week.doneMin, week.missed, week.skipped, week.tasksDone],
    ['2026-12-07', 60, 0, 1, 1]
  );
});
