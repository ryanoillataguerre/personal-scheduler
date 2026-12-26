// The loop: sweep missed blocks back into the queue, rebuild the plan from
// now, save it, and push the difference to Google Calendar.
import { Block, Habit, Task } from '@prisma/client';
import { DateTime } from 'luxon';
import { recordOutcomes, removeBlocks } from '../blocks/queries.js';
import CalendarsService from '../calendars/service.js';
import GoogleService from '../google/service.js';
import { habitDays } from '../habits/periods.js';
import HabitsService from '../habits/service.js';
import { expandWindows, Hours, upgradeHours } from '../hours/hours.js';
import PeopleService from '../people/service.js';
import {
  gapEnd,
  merged,
  schedule,
  type Interval,
  type SchedTask,
} from '../scheduler/scheduler.js';
import SettingsService, { toSettings } from '../settings/service.js';
import { toBlockDto } from '../state/types.js';
import TasksService from '../tasks/service.js';
import { toTaskDto } from '../tasks/types.js';
import UsersService from '../users/service.js';
import { withUserLock } from '../utils/lock.js';
import logger from '../utils/logger.js';
import dbClient, { Db, toJson, withTx } from '../utils/prisma.js';
import { weekFits, whyNoRoom } from './fit.js';
import {
  EMPTY_PLAN,
  GRANULARITY_MIN,
  PlanInfo,
  type PlanPreview,
} from './types.js';

const MIN = 60_000;
/** With the last plan older than this, the server was off: it plans every few minutes. */
const DOWN_MIN = 30;
/** How long a block that ended meanwhile waits for an answer. */
const HOLD_DAYS = 2;

/** A start date means from the beginning of that day, in the user's time zone. */
export const startTime = (date: string, zone: string): number =>
  DateTime.fromISO(date, { zone }).startOf('day').toMillis();

/** A due date means by the end of that day, in the user's time zone. */
export const dueTime = (date: string, zone: string): number =>
  DateTime.fromISO(date, { zone }).plus({ days: 1 }).startOf('day').toMillis();

/** When an event starts, in the user's time zone. */
export const fixedTime = (at: string, zone: string): number =>
  DateTime.fromISO(at, { zone }).toMillis();

/** For a habit kept to certain days or a set time: where its occurrence may go. */
function habitTimes(
  t: Task,
  h: Habit | undefined,
  now: number,
  horizonEnd: number,
  zone: string
) {
  if (!h || !t.periodStart || !t.periodEnd) return {};
  if (!h.days.length && !h.timeFrom) return {};
  const days = habitDays(
    h,
    Math.max(t.periodStart.getTime(), now),
    Math.min(t.periodEnd.getTime(), horizonEnd),
    zone
  );
  if (h.timeFrom) {
    return { ownWindows: days.map((d) => ({ ...d.window!, day: d.date })) };
  }
  return { onlyDays: days.map((d) => d.date) };
}

// Replans run one at a time for each user; requests that arrive mid-run
// share the next one. Different users do not wait for each other.
interface Turn {
  running: Promise<PlanInfo> | null;
  queued: Promise<PlanInfo> | null;
}
const turns = new Map<string, Turn>();

// Calendar syncs also run one at a time for each user, so two of them never
// create the same event twice. One asked for while another is running makes
// that one go round again when it finishes.
interface Sync {
  again: boolean;
  done: Promise<void>;
}
const syncs = new Map<string, Sync>();

function syncCalendar(userId: string, google: GoogleService): Promise<void> {
  const current = syncs.get(userId);
  if (current) {
    current.again = true;
    return current.done;
  }
  const mine: Sync = { again: false, done: Promise.resolve() };
  mine.done = (async () => {
    try {
      do {
        mine.again = false;
        await google.syncEvents(userId);
      } while (mine.again);
    } finally {
      // In the same step as the last check of `again`, so a request that
      // arrives next starts a sync of its own.
      syncs.delete(userId);
    }
  })();
  syncs.set(userId, mine);
  return mine.done;
}

class PlanService {
  constructor(private db: Db = dbClient) {}

  /** What the last planning run found for this user. */
  async getInfo(userId: string): Promise<PlanInfo> {
    const row = await new SettingsService(this.db).row(userId);
    return { ...EMPTY_PLAN, ...((row.plan ?? {}) as Partial<PlanInfo>) };
  }

  /**
   * The planning step itself. It runs as one transaction, so the plan is
   * never half-updated. `now` and `busy` are passed in, which is what lets
   * tests run it against a clock they control.
   *
   * With `wasDown`, the server was off until now, and nobody could mark what
   * ended meanwhile. Those blocks are held for an answer.
   */
  async planNow(
    userId: string,
    now: number,
    busy: Interval[],
    wasDown = false
  ): Promise<PlanInfo> {
    return withTx(
      this.db,
      async (tx) => {
        const row = await new SettingsService(tx).row(userId);
        const s = toSettings(row);
        const prev = {
          ...EMPTY_PLAN,
          ...((row.plan ?? {}) as Partial<PlanInfo>),
        };
        let lastMissed = prev.lastMissed;

        // 1. A block that ended, plus the grace period, without being marked done
        //    was missed. Record that and remove it; its minutes go back to the
        //    task automatically because only done blocks count as progress.
        const over = await tx.block.findMany({
          where: {
            userId,
            status: 'Planned',
            end: { lte: new Date(now - s.graceMin * MIN) },
            // An event cannot be missed and planned again.
            task: { fixedAt: null },
          },
        });
        const holding = now - HOLD_DAYS * 24 * 60 * MIN;
        const held = over.filter(
          (b) => (b.held || wasDown) && b.end.getTime() > holding
        );
        await tx.block.updateMany({
          where: { userId, id: { in: held.map((b) => b.id) }, held: false },
          data: { held: true },
        });
        const missed = over.filter((b) => !held.includes(b));
        const missedByTask = new Map<string, number>();
        for (const b of missed) {
          missedByTask.set(b.taskId, (missedByTask.get(b.taskId) ?? 0) + 1);
        }
        for (const [taskId, count] of missedByTask) {
          await tx.task.updateMany({
            where: { id: taskId, userId },
            data: { missedCount: { increment: count } },
          });
        }
        await recordOutcomes(tx, userId, missed, 'Missed', now);
        await removeBlocks(tx, userId, missed);
        if (missed.length) lastMissed = { at: now, count: missed.length };

        // 2. Habits: create the coming days' and weeks' occurrences, and lapse the
        //    ones whose day or week has ended.
        await new HabitsService(tx).sync(userId, now, s);

        // Events: one block each, at their own time. They are placed before
        // the work, which then goes around them.
        const events = await this.placeEvents(tx, userId, now, s.zone);

        // 3. Blocks already under way (or ended but still in grace) stay put.
        const pinned = await tx.block.findMany({
          where: {
            userId,
            status: 'Planned',
            start: { lte: new Date(now) },
            task: { fixedAt: null },
          },
        });
        const pinnedMin = new Map<string, number>();
        for (const b of pinned) {
          pinnedMin.set(b.taskId, (pinnedMin.get(b.taskId) ?? 0) + minutes(b));
        }

        // 4. Plan everything that is left.
        const tasks = await tx.task.findMany({
          where: {
            userId,
            status: 'Open',
            fixedAt: null,
            // Not a habit's day that is over and only waits for an answer.
            OR: [{ periodEnd: null }, { periodEnd: { gt: new Date(now) } }],
          },
        });
        const habits = new Map(
          (await tx.habit.findMany({ where: { userId, deletedAt: null } })).map(
            (h) => [h.id, h]
          )
        );
        const horizonEnd = DateTime.fromMillis(now, { zone: s.zone })
          .startOf('day')
          .plus({ days: s.horizonDays })
          .toMillis();
        // A daily cap has to count what was already done or is under way today.
        const capped = tasks.filter((t) => t.maxPerDayMin).map((t) => t.id);
        const counted = capped.length
          ? await tx.block.findMany({
              where: {
                userId,
                taskId: { in: capped },
                OR: [{ status: 'Done' }, { start: { lte: new Date(now) } }],
              },
            })
          : [];
        const usedByTask = new Map<string, Record<string, number>>();
        for (const b of counted) {
          const used = usedByTask.get(b.taskId) ?? {};
          const day = DateTime.fromJSDate(b.start, {
            zone: s.zone,
          }).toISODate()!;
          used[day] = (used[day] ?? 0) + (b.creditMin ?? minutes(b));
          usedByTask.set(b.taskId, used);
        }
        const schedTasks: SchedTask[] = tasks.map((t) => ({
          id: t.id,
          priority: t.priority,
          remainingMin: Math.max(
            0,
            t.durationMin - t.doneMin - (pinnedMin.get(t.id) ?? 0)
          ),
          minChunkMin: t.minChunkMin,
          blocks: t.allowedBlocks,
          createdAt: t.createdAt.getTime(),
          notBefore:
            Math.max(
              t.notBefore?.getTime() ?? 0,
              t.periodStart?.getTime() ?? 0,
              t.startDate ? startTime(t.startDate, s.zone) : 0
            ) || null,
          dueBy: t.dueDate ? dueTime(t.dueDate, s.zone) : null,
          notAfter: t.periodEnd?.getTime() ?? null,
          ...habitTimes(
            t,
            habits.get(t.habitId ?? ''),
            now,
            horizonEnd,
            s.zone
          ),
          maxChunkMin: t.maxChunkMin,
          maxPerDayMin: t.maxPerDayMin,
          usedByDay: t.maxPerDayMin ? (usedByTask.get(t.id) ?? {}) : undefined,
        }));
        const windows = expandWindows(
          upgradeHours(row.hours as unknown as Hours),
          now,
          s.zone,
          s.horizonDays
        );
        const blocked: Interval[] = [
          ...busy,
          ...events,
          // Time kept for people. Work does not get to have it.
          ...(await new PeopleService(tx).kept(userId, now, horizonEnd)),
          ...pinned.map((b) => ({
            start: b.start.getTime(),
            end: gapEnd(b.end.getTime(), s.bufferMin * MIN, windows),
          })),
        ];
        const result = schedule({
          now,
          tasks: schedTasks,
          windows,
          busy: blocked,
          granularityMin: GRANULARITY_MIN,
          bufferMin: s.bufferMin,
          cushionMin: s.deadlineCushionHours * 60,
        });

        // 5. Save the difference, so unchanged blocks keep their calendar events.
        const future = await tx.block.findMany({
          where: {
            userId,
            status: 'Planned',
            start: { gt: new Date(now) },
            task: { fixedAt: null },
          },
        });
        const key = (taskId: string, start: number, end: number) =>
          `${taskId}:${start}:${end}`;
        const wanted = new Map(
          result.blocks.map((b) => [key(b.taskId, b.start, b.end), b])
        );
        const dropped: Block[] = [];
        for (const b of future) {
          const k = key(b.taskId, b.start.getTime(), b.end.getTime());
          if (wanted.has(k)) wanted.delete(k);
          else dropped.push(b);
        }
        await removeBlocks(tx, userId, dropped);
        if (wanted.size) {
          await tx.block.createMany({
            data: [...wanted.values()].map((b) => ({
              userId,
              taskId: b.taskId,
              start: new Date(b.start),
              end: new Date(b.end),
            })),
          });
        }

        const info: PlanInfo = {
          at: now,
          unscheduled: result.unscheduled.map((u) => ({
            ...u,
            why: whyNoRoom(
              schedTasks.find((t) => t.id === u.taskId)!,
              windows,
              blocked,
              now
            ),
          })),
          urgent: result.urgent,
          late: result.late,
          lastMissed,
          // What the main screen shows as busy: the calendar's time only, not
          // the blocks under way that were also planned around.
          busy: merged(
            busy
              .filter((b) => b.end > now && b.start < horizonEnd)
              .map((b) => ({
                start: Math.max(b.start, now),
                end: Math.min(b.end, horizonEnd),
              }))
          ),
          weeks: weekFits({
            now,
            zone: s.zone,
            horizonEnd,
            tasks: schedTasks,
            windows,
            busy: blocked,
          }),
        };
        await tx.userSettings.update({
          where: { userId },
          data: { plan: toJson(info) },
        });
        return info;
      },
      // Longer than Prisma's 5 second default: a first plan creates a lot of rows.
      { maxWait: 10_000, timeout: 60_000 }
    );
  }

  /**
   * Put each event's block at its time, moving the one it has so that it keeps
   * its calendar event. An event that is over is closed. Returns the time
   * events still take up.
   */
  private async placeEvents(
    tx: Db,
    userId: string,
    now: number,
    zone: string
  ): Promise<Interval[]> {
    const events = await tx.task.findMany({
      where: { userId, status: 'Open', fixedAt: { not: null } },
      include: { plannedBlocks: { orderBy: { start: 'asc' } } },
    });
    const ahead: Interval[] = [];
    for (const t of events) {
      const from = fixedTime(t.fixedAt!, zone);
      const to = from + t.durationMin * MIN;
      const over = to <= now;
      const at = { start: new Date(from), end: new Date(to) };
      const status = over ? ('Done' as const) : ('Planned' as const);
      // More than one is left over when a task that was split became an event.
      const [block, ...extra] = t.plannedBlocks;
      await removeBlocks(tx, userId, extra);
      if (!block) {
        await tx.block.create({
          data: { userId, taskId: t.id, ...at, status },
        });
      } else if (block.start.getTime() !== from || block.end.getTime() !== to) {
        await tx.block.update({
          where: { id: block.id, userId },
          data: { ...at, status, synced: false },
        });
      } else if (over) {
        await tx.block.update({
          where: { id: block.id, userId },
          data: { status },
        });
      }
      if (over) {
        await tx.task.update({
          where: { id: t.id, userId },
          data: { status: 'Done', completedAt: at.end },
        });
      } else ahead.push({ start: from, end: to });
    }
    return ahead;
  }

  /**
   * What the plan would be with this task added, or changed when `id` is
   * given. The change and the planning step both really run, in a transaction
   * that is always rolled back, so a preview can never disagree with the plan
   * that follows. Busy time is what the last plan was built around: asking
   * the calendar again would be too slow to do while someone types.
   */
  async preview(
    userId: string,
    body: unknown,
    id?: string,
    now = Date.now()
  ): Promise<PlanPreview> {
    const { busy } = await this.getInfo(userId);
    let found: PlanPreview | undefined;
    const undo = new Error('Preview only');
    await withUserLock(userId, () =>
      withTx(
        this.db,
        async (tx) => {
          const tasks = new TasksService(tx);
          const taskId = id ?? (await tasks.create(userId, body, now)).id;
          if (id) await tasks.update(userId, id, body, now);
          const plan = await new PlanService(tx).planNow(userId, now, busy);
          const { zone } = await new SettingsService(tx).get(userId);
          const today = DateTime.fromMillis(now, { zone }).startOf('day');
          const blocks = await tx.block.findMany({
            where: { userId, end: { gte: today.toJSDate() } },
            orderBy: { start: 'asc' },
          });
          found = {
            task: toTaskDto(await tasks.get(userId, taskId)),
            blocks: blocks.map(toBlockDto),
            plan,
          };
          throw undo;
        },
        { maxWait: 10_000, timeout: 60_000 }
      )
    ).catch((e) => {
      if (e !== undo) throw e;
    });
    return found!;
  }

  private async replanOnce(
    userId: string,
    syncInBackground: boolean
  ): Promise<PlanInfo> {
    const google = new GoogleService(this.db);
    const now = Date.now();
    const s = await new SettingsService(this.db).get(userId);
    const until = now + s.horizonDays * 24 * 60 * MIN;
    const calendars = new CalendarsService(this.db);
    const busy = [
      ...((await calendars.coversSignIn(userId))
        ? []
        : await google.fetchBusy(userId, now, until)),
      ...(await calendars.busy(userId, now, until)),
    ];
    const info = await withUserLock(userId, async () => {
      // Read under the lock: a plan made meanwhile means the server is back.
      const { at } = await this.getInfo(userId);
      const wasDown = at > 0 && Date.now() - at > DOWN_MIN * MIN;
      return this.planNow(userId, Date.now(), busy, wasDown);
    });
    const synced = syncCalendar(userId, google);
    if (syncInBackground) {
      // syncEvents keeps its own failures for the app to show. This is for
      // anything else, so that it is logged and not left unhandled.
      synced.catch((e) => logger.error('Calendar sync failed:', e));
    } else {
      await synced;
    }
    return info;
  }

  /**
   * Fetch busy time, rebuild this user's plan and sync it to their calendar.
   *
   * With `syncInBackground` the answer comes as soon as the plan is saved and
   * the calendar catches up afterwards: writing events to Google takes a call
   * each, and someone who has just tapped Done should not wait for them.
   * Blocks stay flagged until they are synced, so a sync that is cut short is
   * picked up by the next one.
   */
  replan(userId: string, syncInBackground = false): Promise<PlanInfo> {
    let turn = turns.get(userId);
    if (!turn) turns.set(userId, (turn = { running: null, queued: null }));
    const mine = turn;
    if (!mine.running) {
      const running = this.replanOnce(userId, syncInBackground).finally(() => {
        mine.running = null;
        if (!mine.queued && turns.get(userId) === mine) turns.delete(userId);
      });
      mine.running = running;
      return running;
    }
    if (!mine.queued) {
      mine.queued = mine.running
        .catch(() => undefined)
        .then(() => {
          mine.queued = null;
          return this.replan(userId, syncInBackground);
        });
    }
    return mine.queued;
  }

  /**
   * The heartbeat: replan every user who has something to plan, picking up new
   * calendar events and sweeping missed blocks. One user's failure does not
   * stop the rest.
   */
  async replanAll(): Promise<void> {
    const calendars = new CalendarsService(this.db);
    const ids = new Set([
      ...(await new UsersService(this.db).idsWithWork()),
      ...(await calendars.userIds()),
    ]);
    for (const id of ids) {
      try {
        await calendars.refresh(id);
        await this.replan(id);
      } catch (e) {
        logger.error(`Replan failed for user ${id}:`, e);
      }
    }
  }
}

const minutes = (b: Pick<Block, 'start' | 'end'>) =>
  (b.end.getTime() - b.start.getTime()) / MIN;

export default PlanService;
