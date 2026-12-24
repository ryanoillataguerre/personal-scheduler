import SettingsService from '../settings/service.js';
import dbClient, { Db } from '../utils/prisma.js';
import { blockMinutes, Review, reviewFrom, summarize } from './summary.js';

/**
 * What the Review screen shows: today's work and what came off the plan
 * undone, then how each recent week went. It reads the past only, and
 * changes nothing.
 */
class ReviewService {
  constructor(private db: Db = dbClient) {}

  async get(userId: string, now = Date.now()): Promise<Review> {
    const { zone } = await new SettingsService(this.db).get(userId);
    const from = new Date(reviewFrom(now, zone));

    const [done, outcomes, occurrences, finished] = await Promise.all([
      this.db.block.findMany({
        // Work only: an event that has passed is not something you did.
        where: {
          userId,
          status: 'Done',
          start: { gte: from },
          task: { fixedAt: null },
        },
        include: {
          task: { select: { title: true, tags: true, habitId: true } },
        },
      }),
      this.db.blockOutcome.findMany({
        where: { userId, start: { gte: from } },
      }),
      this.db.task.findMany({
        where: { userId, habitId: { not: null }, periodStart: { gte: from } },
        include: {
          habit: { select: { title: true, kind: true, sessionMin: true } },
        },
      }),
      this.db.task.findMany({
        where: {
          userId,
          habitId: null,
          fixedAt: null,
          status: 'Done',
          completedAt: { gte: from },
        },
        select: { completedAt: true },
      }),
    ]);

    return summarize({
      now,
      zone,
      done: done.map((b) => ({
        taskId: b.taskId,
        habitId: b.task.habitId,
        title: b.task.title,
        tags: b.task.tags,
        start: b.start.getTime(),
        minutes: blockMinutes(b),
      })),
      outcomes: outcomes.map((o) => ({
        id: o.id,
        taskId: o.taskId,
        habitId: o.habitId,
        title: o.title,
        kind: o.kind === 'Missed' ? ('missed' as const) : ('skipped' as const),
        start: o.start.getTime(),
        end: o.end.getTime(),
      })),
      occurrences: occurrences.flatMap((t) =>
        t.habit && t.habitId && t.periodStart
          ? [
              {
                habitId: t.habitId,
                // The habit's name now, so a renamed habit is one line.
                title: t.habit.title,
                kind: t.habit.kind.toLowerCase() as 'daily' | 'days' | 'hours',
                sessionMin: t.habit.sessionMin,
                periodStart: t.periodStart.getTime(),
                durationMin: t.durationMin,
                doneMin: t.doneMin,
              },
            ]
          : []
      ),
      finished: finished.flatMap((t) =>
        t.completedAt ? [{ completedAt: t.completedAt.getTime() }] : []
      ),
    });
  }
}

export default ReviewService;
