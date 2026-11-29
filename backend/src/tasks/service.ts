import { Task } from '@prisma/client';
import { markTaskUnsynced, removeBlocksWhere } from '../blocks/queries.js';
import { BadRequestError, NotFoundError } from '../utils/errors/index.js';
import dbClient, { Db, withTx } from '../utils/prisma.js';
import { asRecord } from '../utils/validation.js';
import { parseTask } from './validation.js';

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
        createdAt: new Date(now),
      },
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
        },
      });
      await markTaskUnsynced(tx, userId, id);
      // Shortened to no more than what is already done: that finishes it.
      if (existing.status === 'Open' && existing.doneMin >= t.durationMin) {
        await new TasksService(tx).finish(userId, id, now);
      }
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
