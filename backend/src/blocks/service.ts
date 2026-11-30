import { Block } from '@prisma/client';
import { GRANULARITY_MIN } from '../plan/types.js';
import TasksService from '../tasks/service.js';
import { BadRequestError } from '../utils/errors/index.js';
import dbClient, { Db, withTx } from '../utils/prisma.js';
import { recordOutcomes, removeBlocks } from './queries.js';

const MIN = 60_000;

class BlocksService {
  constructor(private db: Db = dbClient) {}

  /** A block of the user's that is still on the plan. */
  private async planned(userId: string, id: string): Promise<Block> {
    const block = await this.db.block.findFirst({ where: { id, userId } });
    if (!block || block.status !== 'Planned') {
      throw new BadRequestError('That block is no longer on the plan.');
    }
    return block;
  }

  /** Credit a block's minutes to its task. */
  async complete(userId: string, id: string, now = Date.now()): Promise<void> {
    const b = await this.planned(userId, id);
    const start = b.start.getTime();
    const end = b.end.getTime();
    const minutes = Math.round((end - start) / MIN);
    const step = GRANULARITY_MIN * MIN;
    await withTx(this.db, async (tx) => {
      if (start > now) {
        // Done ahead of time: free the slot, and record the work as just finished
        // so it shows as done today and counts toward a habit's daily limit.
        const finished = Math.floor(now / step) * step;
        await tx.block.update({
          where: { id, userId },
          data: {
            status: 'Done',
            start: new Date(finished - minutes * MIN),
            end: new Date(finished),
            creditMin: minutes,
            synced: false,
          },
        });
      } else {
        // Finished early: give the rest of the slot back.
        const finished = Math.min(
          end,
          Math.max(start + step, Math.ceil(now / step) * step)
        );
        await tx.block.update({
          where: { id, userId },
          data: {
            status: 'Done',
            end: new Date(finished),
            creditMin: minutes,
            synced: false,
          },
        });
      }
      await new TasksService(tx).credit(userId, b.taskId, minutes, now);
    });
  }

  /**
   * "Not now" / "Didn't do it": put the block's time back in the queue. The task
   * is held until the skipped block would have ended, so it is not simply put
   * straight back into the same slot.
   */
  async skip(userId: string, id: string, now = Date.now()): Promise<void> {
    const b = await this.planned(userId, id);
    await withTx(this.db, async (tx) => {
      await tx.task.update({
        where: { id: b.taskId, userId },
        data: { missedCount: { increment: 1 }, notBefore: b.end },
      });
      await recordOutcomes(tx, userId, [b], 'Skipped', now);
      await removeBlocks(tx, userId, [b]);
    });
  }

  /**
   * Take back a done block: its minutes come off the task, and the block and
   * its calendar event go. This is what "Undo" does after logging time.
   */
  async undo(userId: string, id: string): Promise<void> {
    const b = await this.db.block.findFirst({ where: { id, userId } });
    if (!b || b.status !== 'Done') {
      throw new BadRequestError('That block is not marked done.');
    }
    const minutes =
      b.creditMin ?? Math.round((b.end.getTime() - b.start.getTime()) / MIN);
    await withTx(this.db, async (tx) => {
      await removeBlocks(tx, userId, [b]);
      await new TasksService(tx).uncredit(userId, b.taskId, minutes);
    });
  }
}

export default BlocksService;
