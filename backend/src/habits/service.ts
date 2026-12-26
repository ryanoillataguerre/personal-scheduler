// Habits: work that repeats. Each habit is turned into ordinary task rows, one
// per day or per week, so the scheduler, the calendar sync and the Done / Not
// now buttons all work on them unchanged. What makes them habits is the
// deadline: an occurrence not finished by the end of its day or week lapses
// instead of piling up.
import { Habit, Task } from '@prisma/client';
import { DateTime } from 'luxon';
import { markTaskUnsynced, removeBlocksWhere } from '../blocks/queries.js';
import SettingsService, { type Settings } from '../settings/service.js';
import TasksService from '../tasks/service.js';
import { parseLogMinutes } from '../tasks/validation.js';
import { BadRequestError, NotFoundError } from '../utils/errors/index.js';
import dbClient, { Db, withTx } from '../utils/prisma.js';
import { asRecord } from '../utils/validation.js';
import { periodsFor, shape, targetFor } from './periods.js';
import { HabitInput, HabitProgress, KIND_TO_DB } from './types.js';
import { parseHabit } from './validation.js';

const MIN = 60_000;

const sameList = (a: string[], b: string[]) =>
  a.length === b.length && a.every((x, i) => x === b[i]);

/** The columns a habit's form fills in. */
const columns = (h: HabitInput) => ({
  title: h.title,
  priority: h.priority,
  sessionMin: h.sessionMin,
  daysPerWeek: h.daysPerWeek,
  weeklyMin: h.weeklyMin,
  minChunkMin: h.minChunkMin,
  maxPerDayMin: h.maxPerDayMin,
  allowedBlocks: h.blocks,
  tags: h.tags,
  notes: h.notes,
  days: h.days,
  timeFrom: h.timeFrom,
  timeTo: h.timeTo,
});

class HabitsService {
  constructor(private db: Db = dbClient) {}

  /** One of the user's habits. A deleted one, or someone else's, is not found. */
  async get(userId: string, id: string): Promise<Habit> {
    const habit = await this.db.habit.findFirst({
      where: { id, userId, deletedAt: null },
    });
    if (!habit) throw new NotFoundError('Habit not found.');
    return habit;
  }

  /** The user's habits, in the order the Habits page shows them. */
  async list(userId: string): Promise<Habit[]> {
    return this.db.habit.findMany({
      where: { userId, deletedAt: null },
      orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  async create(
    userId: string,
    body: unknown,
    now = Date.now()
  ): Promise<Habit> {
    const h = parseHabit(asRecord(body));
    return this.db.habit.create({
      data: {
        userId,
        kind: KIND_TO_DB[h.kind],
        ...columns(h),
        createdAt: new Date(now),
      },
    });
  }

  /** Change a habit. Open occurrences pick the change up at the next plan. */
  async update(userId: string, id: string, body: unknown): Promise<void> {
    const existing = await this.get(userId, id);
    const h = parseHabit(asRecord(body), existing);
    await this.db.habit.update({ where: { id, userId }, data: columns(h) });
  }

  /** Pause or resume. Pausing takes the habit's unfinished occurrences off the plan. */
  async setActive(
    userId: string,
    id: string,
    active: boolean,
    now = Date.now()
  ): Promise<void> {
    await this.get(userId, id);
    await withTx(this.db, async (tx) => {
      await tx.habit.update({ where: { id, userId }, data: { active } });
      if (!active) await new HabitsService(tx).clearOpen(userId, id, now);
    });
  }

  /**
   * Delete a habit. The row is kept and marked deleted, so its finished
   * occurrences still point at it and stay off the task list.
   */
  async delete(userId: string, id: string, now = Date.now()): Promise<void> {
    await this.get(userId, id);
    await withTx(this.db, async (tx) => {
      await new HabitsService(tx).clearOpen(userId, id, now);
      await tx.habit.update({
        where: { id, userId },
        data: { deletedAt: new Date(now) },
      });
    });
  }

  /**
   * "Log": time spent on a habit, whatever the plan had for it. The minutes go
   * to today's (daily) or this week's occurrence, and may take it past what
   * the habit asks for.
   */
  async log(
    userId: string,
    id: string,
    body: unknown,
    now = Date.now()
  ): Promise<void> {
    const h = await this.get(userId, id);
    if (!h.active) {
      throw new BadRequestError('This habit is paused. Resume it to log time.');
    }
    const minutes = parseLogMinutes(body);
    await withTx(this.db, async (tx) => {
      const s = await new SettingsService(tx).get(userId);
      // The occurrence to credit is normally there already; this makes sure.
      await new HabitsService(tx).sync(userId, now, s);
      const [period] = periodsFor(h.kind, now, s.zone, 1);
      const periodStart = new Date(period.start);
      const row =
        (await tx.task.findFirst({
          where: { userId, habitId: id, periodStart },
        })) ??
        // Nothing is asked of the habit today or this week (not one of its
        // days, say). The work still counts: keep it on a finished occurrence
        // of no length, which the planner leaves alone.
        (await tx.task.create({
          data: {
            userId,
            title: h.title,
            priority: h.priority,
            durationMin: 0,
            minChunkMin: shape(h).minChunk,
            allowedBlocks: h.allowedBlocks,
            tags: h.tags,
            notes: h.notes,
            createdAt: h.createdAt,
            habitId: id,
            periodStart,
            periodEnd: new Date(period.end),
            status: 'Done',
            completedAt: new Date(now),
          },
        }));
      await new TasksService(tx).record(userId, row.id, minutes, now);
    });
  }

  /** Retire an occurrence: forget it if untouched, otherwise keep it as a record. */
  private async retire(userId: string, t: Task, at: number): Promise<void> {
    if (t.doneMin === 0) {
      await new TasksService(this.db).delete(userId, t.id);
      return;
    }
    await removeBlocksWhere(this.db, userId, {
      taskId: t.id,
      status: 'Planned',
    });
    await this.db.task.updateMany({
      where: { id: t.id, userId },
      data: { status: 'Lapsed', completedAt: new Date(at) },
    });
  }

  /** Take a habit's unfinished occurrences off the plan. */
  private async clearOpen(
    userId: string,
    habitId: string,
    now: number
  ): Promise<void> {
    const open = await this.db.task.findMany({
      where: { userId, habitId, status: 'Open' },
    });
    for (const t of open) await this.retire(userId, t, now);
  }

  /**
   * Bring task rows in line with the habits: create occurrences out to the
   * horizon, carry edits over to open ones, and lapse those whose time is up.
   * Runs inside the planning step.
   */
  async sync(userId: string, now: number, s: Settings): Promise<void> {
    await withTx(this.db, (tx) =>
      new HabitsService(tx).syncInTx(userId, now, s)
    );
  }

  private async syncInTx(
    userId: string,
    now: number,
    s: Settings
  ): Promise<void> {
    const habits = await this.db.habit.findMany({
      where: { userId, active: true, deletedAt: null },
    });
    // Every period looked at below starts this week or later.
    const weekStart = DateTime.fromMillis(now, { zone: s.zone })
      .startOf('day')
      .startOf('week');
    const existing = habits.length
      ? await this.db.task.findMany({
          where: {
            userId,
            habitId: { in: habits.map((h) => h.id) },
            periodStart: { gte: weekStart.toJSDate() },
          },
        })
      : [];
    const key = (habitId: string, periodStart: number) =>
      `${habitId}:${periodStart}`;
    const occurrences = new Map(
      existing.map((t) => [key(t.habitId!, t.periodStart!.getTime()), t])
    );
    const tasks = new TasksService(this.db);

    for (const h of habits) {
      const c = shape(h);
      for (const period of periodsFor(h.kind, now, s.zone, s.horizonDays)) {
        if (period.end <= now) continue;
        const target = targetFor(h, period, s.zone);
        const row = occurrences.get(key(h.id, period.start));
        if (!row) {
          if (target > 0) {
            await this.db.task.create({
              data: {
                userId,
                title: h.title,
                priority: h.priority,
                durationMin: target,
                minChunkMin: c.minChunk,
                maxChunkMin: c.maxChunk,
                maxPerDayMin: c.maxPerDay,
                allowedBlocks: h.allowedBlocks,
                tags: h.tags,
                notes: h.notes,
                // Occurrences rank by when the habit was made, not when the row was.
                createdAt: h.createdAt,
                habitId: h.id,
                periodStart: new Date(period.start),
                periodEnd: new Date(period.end),
              },
            });
          }
          continue;
        }
        if (row.status !== 'Open') continue;
        if (target <= 0) {
          await this.retire(userId, row, now);
          continue;
        }
        // These show on the calendar event, so a change has to be pushed to Google.
        const shown =
          row.title !== h.title ||
          row.priority !== h.priority ||
          !sameList(row.tags, h.tags) ||
          row.notes !== h.notes;
        const changed =
          shown ||
          row.durationMin !== target ||
          row.minChunkMin !== c.minChunk ||
          row.maxChunkMin !== c.maxChunk ||
          row.maxPerDayMin !== c.maxPerDay ||
          !sameList(row.allowedBlocks, h.allowedBlocks);
        if (changed) {
          await this.db.task.update({
            where: { id: row.id, userId },
            data: {
              title: h.title,
              priority: h.priority,
              durationMin: target,
              minChunkMin: c.minChunk,
              maxChunkMin: c.maxChunk,
              maxPerDayMin: c.maxPerDay,
              allowedBlocks: h.allowedBlocks,
              tags: h.tags,
              notes: h.notes,
            },
          });
        }
        if (shown) await markTaskUnsynced(this.db, userId, row.id);
        if (row.doneMin >= target) await tasks.finish(userId, row.id, now);
      }
    }

    // Time is up: the day or week ended (plus the grace period) with work left.
    const overdue = await this.db.task.findMany({
      where: {
        userId,
        habitId: { not: null },
        status: 'Open',
        periodEnd: { lte: new Date(now - s.graceMin * MIN) },
        // One with a block still to be answered for waits for the answer.
        plannedBlocks: { none: { status: 'Planned', held: true } },
      },
    });
    for (const t of overdue) {
      await removeBlocksWhere(this.db, userId, {
        taskId: t.id,
        status: 'Planned',
      });
      await this.db.task.updateMany({
        where: { id: t.id, userId },
        data: { status: 'Lapsed', completedAt: t.periodEnd },
      });
    }
  }

  /**
   * This week's progress for each of the given habits, keyed by habit id.
   * `unscheduled` is the last plan's leftover minutes per task.
   */
  async progress(
    userId: string,
    habits: Pick<Habit, 'id'>[],
    now: number,
    zone: string,
    unscheduled: Map<string, number>
  ): Promise<Map<string, HabitProgress>> {
    const out = new Map<string, HabitProgress>();
    if (!habits.length) return out;
    const ids = habits.map((h) => h.id);
    const week = DateTime.fromMillis(now, { zone }).startOf('week');
    const rows = await this.db.task.findMany({
      where: {
        userId,
        habitId: { in: ids },
        periodStart: {
          gte: week.toJSDate(),
          lt: week.plus({ weeks: 1 }).toJSDate(),
        },
      },
      include: { habit: { select: { kind: true, sessionMin: true } } },
    });
    // Time logged past what was asked counts in full, except that a day of a
    // daily habit is one day however long it ran.
    const counted = (r: (typeof rows)[number]) =>
      r.habit?.kind === 'Daily'
        ? Math.min(r.doneMin, r.durationMin || r.habit.sessionMin)
        : r.doneMin;
    const upcoming = await this.db.block.findMany({
      where: {
        userId,
        status: 'Planned',
        end: { gt: new Date(now) },
        task: { habitId: { in: ids } },
      },
      select: { start: true, task: { select: { habitId: true } } },
      orderBy: { start: 'asc' },
    });
    const nextStart = new Map<string, number>();
    for (const b of upcoming) {
      const habitId = b.task.habitId!;
      if (!nextStart.has(habitId)) nextStart.set(habitId, b.start.getTime());
    }
    for (const id of ids) {
      const mine = rows.filter((r) => r.habitId === id);
      const current = mine.find(
        (r) => r.periodStart!.getTime() <= now && now < r.periodEnd!.getTime()
      );
      out.set(id, {
        weekDoneMin: mine.reduce((sum, r) => sum + counted(r), 0),
        weekTargetMin: mine.reduce((sum, r) => sum + r.durationMin, 0),
        nextStart: nextStart.get(id) ?? null,
        current: current
          ? (current.status.toLowerCase() as HabitProgress['current'])
          : 'none',
        noRoomMin: current ? (unscheduled.get(current.id) ?? 0) : 0,
      });
    }
    return out;
  }
}

export default HabitsService;
