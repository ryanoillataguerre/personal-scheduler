import { Block, Prisma } from '@prisma/client';
import { Db } from '../utils/prisma.js';

/**
 * Take blocks off the plan. A block that has a calendar event leaves the
 * event's id behind in pending_event_deletes, and the sync step deletes it
 * from the calendar later.
 */
export async function removeBlocks(
  db: Db,
  userId: string,
  blocks: Pick<Block, 'id' | 'eventId'>[]
): Promise<void> {
  if (!blocks.length) return;
  const eventIds = [
    ...new Set(blocks.map((b) => b.eventId).filter((e): e is string => !!e)),
  ];
  if (eventIds.length) {
    await db.pendingEventDelete.createMany({
      data: eventIds.map((eventId) => ({ userId, eventId })),
      skipDuplicates: true,
    });
  }
  await db.block.deleteMany({
    where: { userId, id: { in: blocks.map((b) => b.id) } },
  });
}

/**
 * Keep a record of planned blocks that were missed or skipped, before they
 * are taken off the plan. Call it ahead of removeBlocks, in the same
 * transaction.
 */
export async function recordOutcomes(
  db: Db,
  userId: string,
  blocks: Pick<Block, 'taskId' | 'start' | 'end'>[],
  kind: 'Missed' | 'Skipped',
  now: number
): Promise<void> {
  if (!blocks.length) return;
  const tasks = await db.task.findMany({
    where: { userId, id: { in: [...new Set(blocks.map((b) => b.taskId))] } },
    select: { id: true, title: true, tags: true, habitId: true },
  });
  const byId = new Map(tasks.map((t) => [t.id, t]));
  await db.blockOutcome.createMany({
    data: blocks.flatMap((b) => {
      const task = byId.get(b.taskId);
      if (!task) return [];
      return [
        {
          userId,
          taskId: task.id,
          habitId: task.habitId,
          title: task.title,
          tags: task.tags,
          kind,
          start: b.start,
          end: b.end,
          at: new Date(now),
        },
      ];
    }),
  });
}

/** removeBlocks for every one of the user's blocks that matches `where`. */
export async function removeBlocksWhere(
  db: Db,
  userId: string,
  where: Prisma.BlockWhereInput
): Promise<void> {
  const blocks = await db.block.findMany({
    where: { ...where, userId },
    select: { id: true, eventId: true },
  });
  await removeBlocks(db, userId, blocks);
}

/**
 * Flag a task's blocks as changed, so the sync step updates their calendar
 * events. Call it when something the event shows has changed.
 */
export async function markTaskUnsynced(
  db: Db,
  userId: string,
  taskId: string
): Promise<void> {
  await db.block.updateMany({
    where: { userId, taskId },
    data: { synced: false },
  });
}
