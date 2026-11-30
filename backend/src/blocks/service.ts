import { Block } from '@prisma/client';
import { DateTime } from 'luxon';
import { GRANULARITY_MIN } from '../plan/types.js';
import SettingsService from '../settings/service.js';
import TasksService from '../tasks/service.js';
import { BadRequestError } from '../utils/errors/index.js';
import dbClient, { Db, withTx } from '../utils/prisma.js';
import { recordOutcomes, removeBlocks } from './queries.js';
import type { DoneInput, SkipInput } from './validation.js';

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

  /**
   * Credit a block's minutes to its task.
   *
   * With `minutes`, only part of the block was done: that much is credited,
   * and the task is held until the block would have ended, so the rest is not
   * planned straight back into the time being given up.
   *
   * With `moreMin`, the task turned out longer than its length said: it is
   * stretched so that much is left after this block, in place of finishing.
   */
  async complete(
    userId: string,
    id: string,
    now = Date.now(),
    input: DoneInput = {}
  ): Promise<void> {
    const b = await this.planned(userId, id);
    const start = b.start.getTime();
    const end = b.end.getTime();
    const whole = Math.round((end - start) / MIN);
    const minutes = input.minutes ?? whole;
    if (minutes > whole) {
      throw new BadRequestError(
        'That is more than the block. Log the extra time on the task instead.'
      );
    }
    const part = minutes < whole;
    const step = GRANULARITY_MIN * MIN;
    // The block shrinks to the time credited, to the planning step.
    const length = Math.ceil(minutes / GRANULARITY_MIN) * step;
    await withTx(this.db, async (tx) => {
      const task = await tx.task.findFirstOrThrow({
        where: { id: b.taskId, userId },
      });
      if (input.moreMin !== undefined) {
        if (task.habitId) {
          throw new BadRequestError(
            'A habit has no length to add to. Log extra time on it instead.'
          );
        }
        await tx.task.update({
          where: { id: task.id, userId },
          data: {
            durationMin: Math.max(
              task.durationMin,
              task.doneMin + minutes + input.moreMin
            ),
          },
        });
      }
      if (start > now) {
        // Done ahead of time: free the slot, and record the work as just finished
        // so it shows as done today and counts toward a habit's daily limit.
        const finished = Math.floor(now / step) * step;
        await tx.block.update({
          where: { id, userId },
          data: {
            status: 'Done',
            start: new Date(finished - length),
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
            end: new Date(part ? Math.min(finished, start + length) : finished),
            creditMin: minutes,
            synced: false,
          },
        });
        if (part) {
          await tx.task.update({
            where: { id: task.id, userId },
            data: { notBefore: b.end },
          });
        }
      }
      await new TasksService(tx).credit(userId, b.taskId, minutes, now);
    });
  }

  /**
   * "Not now" / "Didn't do it": put the block's time back in the queue. The task
   * is held until the skipped block would have ended, so it is not simply put
   * straight back into the same slot. With `until`, it is held until the start
   * of that day instead.
   */
  async skip(
    userId: string,
    id: string,
    now = Date.now(),
    input: SkipInput = {}
  ): Promise<void> {
    const b = await this.planned(userId, id);
    let notBefore = b.end;
    if (input.until) {
      const { zone } = await new SettingsService(this.db).get(userId);
      const day = DateTime.fromISO(input.until, { zone }).startOf('day');
      if (day.toMillis() <= now) {
        throw new BadRequestError('Pick a day after today.');
      }
      const task = await this.db.task.findFirstOrThrow({
        where: { id: b.taskId, userId },
      });
      if (task.periodEnd && day.toMillis() >= task.periodEnd.getTime()) {
        throw new BadRequestError(
          "That is after this habit's day or week ends. It can only move within it."
        );
      }
      if (day.toMillis() > b.end.getTime()) notBefore = day.toJSDate();
    }
    await withTx(this.db, async (tx) => {
      await tx.task.update({
        where: { id: b.taskId, userId },
        data: { missedCount: { increment: 1 }, notBefore },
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
