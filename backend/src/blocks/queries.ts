import { Block, Prisma } from '@prisma/client';
import { Db } from '../utils/prisma.js';

/**
 * Take blocks off the plan. A block that has a calendar event leaves the
 * event's id behind in pending_event_deletes, and the sync step deletes it
 * from Google later.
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
