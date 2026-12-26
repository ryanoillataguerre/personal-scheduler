import { Task } from '@prisma/client';
import { markTaskUnsynced, removeBlocksWhere } from '../blocks/queries.js';
import { GRANULARITY_MIN } from '../plan/types.js';
import { BadRequestError, NotFoundError } from '../utils/errors/index.js';
import dbClient, { Db, withTx } from '../utils/prisma.js';
import { asRecord } from '../utils/validation.js';
import { STUCK_AFTER } from './types.js';
import { parseLogMinutes, parseTask } from './validation.js';

const MIN = 60_000;
const MOST_AT_ONCE = 50;

class TasksService {
  constructor(private db: Db = dbClient) {}

  /** One of the user's tasks. Someone else's id is simply not found. */
  async get(userId: string, id: string): Promise<Task> {
    const task = await this.db.task.findFirst({ where: { id, userId } });
    if (!task) throw new NotFoundError('Task not found.');
    return task;
  }

  async create(userId: string, body: unknown, now = Date.now()): Promise<Task> {
    const t = parseTask(asRecord(body));
    return this.db.task.create({
      data: {
        userId,
        title: t.title,
        priority: t.priority,
        durationMin: t.durationMin,
        minChunkMin: t.minChunkMin,
        allowedBlocks: t.blocks,
        tags: t.tags,
        notes: t.notes,
        dueDate: t.dueDate,
        startDate: t.startDate,
        fixedAt: t.fixedAt,
        createdAt: new Date(now),
      },
    });
  }

  /** Add several at once. If one cannot be read, none is added. */
  async createMany(
    userId: string,
    body: unknown,
    now = Date.now()
  ): Promise<void> {
    const { tasks } = asRecord(body);
    if (!Array.isArray(tasks) || !tasks.length || tasks.length > MOST_AT_ONCE) {
      throw new BadRequestError(`Send 1 to ${MOST_AT_ONCE} tasks.`);
    }
    await withTx(this.db, async (tx) => {
      const service = new TasksService(tx);
      // A moment apart, so they stay in the order they came in.
      for (const [i, task] of tasks.entries()) {
        await service.create(userId, task, now + i);
      }
    });
  }

  async update(
    userId: string,
    id: string,
    body: unknown,
    now = Date.now()
  ): Promise<void> {
    const existing = await this.get(userId, id);
    if (existing.habitId) {
      throw new BadRequestError(
        'This block comes from a habit. Edit the habit instead.'
      );
    }
    const t = parseTask(asRecord(body), existing);
    await withTx(this.db, async (tx) => {
      await tx.task.update({
        where: { id, userId },
        data: {
          title: t.title,
          priority: t.priority,
          durationMin: t.durationMin,
          minChunkMin: t.minChunkMin,
          allowedBlocks: t.blocks,
          tags: t.tags,
          notes: t.notes,
          dueDate: t.dueDate,
          startDate: t.startDate,
          fixedAt: t.fixedAt,
        },
      });
      await markTaskUnsynced(tx, userId, id);
      // Changed after being asked about: it starts again with a clean slate.
      if (existing.missedCount >= STUCK_AFTER) {
        await new TasksService(tx).startAgain(userId, id);
      }
      // Shortened to no more than what is already done: that finishes it.
      if (existing.status === 'Open' && existing.doneMin >= t.durationMin) {
        await new TasksService(tx).finish(userId, id, now);
      }
    });
  }

  /** Forget how often a task came off the plan, so it is asked about afresh. */
  private async startAgain(userId: string, id: string): Promise<void> {
    await this.db.task.update({
      where: { id, userId },
      data: { missedCount: 0 },
    });
    await this.db.notice.deleteMany({
      where: { userId, key: `stuck:${id}` },
    });
  }

  /**
   * What to do about a task that keeps coming off the plan: keep trying, or
   * let it go in pieces half as long. Changing or deleting it are the others.
   */
  async retry(userId: string, id: string, body: unknown): Promise<void> {
    const t = await this.get(userId, id);
    if (t.habitId || t.fixedAt || t.status !== 'Open') {
      throw new BadRequestError('Only an open task can be tried again.');
    }
    await withTx(this.db, async (tx) => {
      if (asRecord(body).smaller === true) {
        const half = Math.floor(t.minChunkMin / 2 / GRANULARITY_MIN);
        await tx.task.update({
          where: { id, userId },
          data: {
            minChunkMin: Math.max(
              Math.min(15, t.minChunkMin),
              half * GRANULARITY_MIN
            ),
          },
        });
      }
      await new TasksService(tx).startAgain(userId, id);
    });
  }

  /** Mark the whole task done and clear whatever was still planned for it. */
  async finish(userId: string, id: string, now = Date.now()): Promise<void> {
    await withTx(this.db, async (tx) => {
      const { count } = await tx.task.updateMany({
        where: { id, userId },
        data: { status: 'Done', completedAt: new Date(now) },
      });
      if (!count) throw new NotFoundError('Task not found.');
      await removeBlocksWhere(tx, userId, { taskId: id, status: 'Planned' });
      await markTaskUnsynced(tx, userId, id);
    });
  }

  /**
   * Credit minutes of work to a task. Reaching its length finishes it. A task
   * that is no longer open simply takes the extra minutes.
   */
  async credit(
    userId: string,
    id: string,
    minutes: number,
    now = Date.now()
  ): Promise<void> {
    await withTx(this.db, async (tx) => {
      const task = await tx.task.update({
        where: { id, userId },
        data: { doneMin: { increment: minutes } },
      });
      if (task.status === 'Open' && task.doneMin >= task.durationMin) {
        await new TasksService(tx).finish(userId, id, now);
      } else {
        await markTaskUnsynced(tx, userId, id);
      }
    });
  }

  /**
   * Take credited minutes back off a task. One that those minutes had finished
   * opens again.
   */
  async uncredit(userId: string, id: string, minutes: number): Promise<void> {
    const t = await this.get(userId, id);
    const doneMin = Math.max(0, t.doneMin - minutes);
    // A habit occurrence that only existed to hold logged work goes with it.
    if (t.habitId && t.durationMin === 0 && doneMin === 0) {
      await this.delete(userId, id);
      return;
    }
    const reopen =
      t.status === 'Done' &&
      t.doneMin >= t.durationMin &&
      doneMin < t.durationMin;
    await withTx(this.db, async (tx) => {
      await tx.task.update({
        where: { id, userId },
        data: reopen
          ? { doneMin, status: 'Open', completedAt: null }
          : { doneMin },
      });
      await markTaskUnsynced(tx, userId, id);
    });
  }

  /**
   * Record work done away from the plan: a done block that ends now, credited
   * to the task. The block puts the work on the main screen and the calendar, and
   * counts toward a daily limit.
   */
  async record(
    userId: string,
    id: string,
    minutes: number,
    now = Date.now()
  ): Promise<void> {
    const step = GRANULARITY_MIN * MIN;
    const end = Math.floor(now / step) * step;
    await withTx(this.db, async (tx) => {
      await tx.block.create({
        data: {
          userId,
          taskId: id,
          status: 'Done',
          start: new Date(end - minutes * MIN),
          end: new Date(end),
          creditMin: minutes,
        },
      });
      await new TasksService(tx).credit(userId, id, minutes, now);
    });
  }

  /** "Log": time spent on an open one-off task, whatever the plan had for it. */
  async log(
    userId: string,
    id: string,
    body: unknown,
    now = Date.now()
  ): Promise<void> {
    const t = await this.get(userId, id);
    if (t.habitId) {
      throw new BadRequestError(
        'This comes from a habit. Log the time on the habit instead.'
      );
    }
    if (t.status !== 'Open') {
      throw new BadRequestError('That task is already finished.');
    }
    await this.record(userId, id, parseLogMinutes(body), now);
  }

  async reopen(userId: string, id: string): Promise<void> {
    const t = await this.get(userId, id);
    // A task finished in full reopens with its whole length to do again.
    const doneMin = t.doneMin >= t.durationMin ? 0 : t.doneMin;
    await this.db.task.update({
      where: { id, userId },
      data: { status: 'Open', completedAt: null, doneMin },
    });
  }

  async delete(userId: string, id: string): Promise<void> {
    await withTx(this.db, async (tx) => {
      await removeBlocksWhere(tx, userId, { taskId: id });
      const { count } = await tx.task.deleteMany({ where: { id, userId } });
      if (!count) throw new NotFoundError('Task not found.');
    });
  }
}

export default TasksService;
