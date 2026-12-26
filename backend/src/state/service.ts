import { DateTime } from 'luxon';
import BackupsService from '../backups/service.js';
import GoogleService, { CalendarInfo } from '../google/service.js';
import HabitsService from '../habits/service.js';
import { toHabitDto } from '../habits/types.js';
import { Hours, upgradeHours } from '../hours/hours.js';
import { EMPTY_PLAN, PlanInfo } from '../plan/types.js';
import ReaderService from '../reader/service.js';
import SettingsService, { toSettings } from '../settings/service.js';
import { toTaskDto } from '../tasks/types.js';
import UsersService from '../users/service.js';
import VoiceService from '../voice/service.js';
import dbClient, { Db } from '../utils/prisma.js';
import { State, toBlockDto } from './types.js';

const DAY = 86_400_000;

class StateService {
  constructor(private db: Db = dbClient) {}

  async get(userId: string, now = Date.now()): Promise<State> {
    const row = await new SettingsService(this.db).row(userId);
    const settings = toSettings(row);
    const dayStart = DateTime.fromMillis(now, { zone: settings.zone })
      .startOf('day')
      .toJSDate();

    // One-off tasks that are open or recently finished, plus the habit
    // occurrences that today's blocks and this week's progress refer to.
    const tasks = await this.db.task.findMany({
      where: {
        userId,
        OR: [
          {
            habitId: null,
            OR: [
              { status: 'Open' },
              { completedAt: { gte: new Date(now - 7 * DAY) } },
            ],
          },
          { habitId: { not: null }, periodEnd: { gt: dayStart } },
        ],
      },
      // A habit's occurrences share its creation time, so they are put in
      // date order. The id settles anything still tied, so the order is the
      // same on every request.
      orderBy: [
        { priority: 'asc' },
        { createdAt: 'asc' },
        { periodStart: 'asc' },
        { id: 'asc' },
      ],
    });

    const plan: PlanInfo = {
      ...EMPTY_PLAN,
      ...((row.plan ?? {}) as Partial<PlanInfo>),
    };
    const unscheduled = new Map(
      plan.unscheduled.map((u) => [u.taskId, u.minutes])
    );
    const habitsService = new HabitsService(this.db);
    const habits = await habitsService.list(userId);
    const progress = await habitsService.progress(
      userId,
      habits,
      now,
      settings.zone,
      unscheduled
    );

    const blocks = await this.db.block.findMany({
      where: { userId, end: { gte: dayStart } },
      orderBy: { start: 'asc' },
    });

    const google = new GoogleService(this.db);
    const connected = await google.connected(userId);
    let calendars: CalendarInfo[] = [];
    let calendarError: string | null = null;
    if (connected) {
      try {
        calendars = await google.listCalendars(userId);
      } catch (e) {
        calendarError = (e as Error).message;
      }
    }

    const isOwner = await new UsersService(this.db).isOwner(userId);
    const user = await this.db.user.findUniqueOrThrow({
      where: { id: userId },
    });

    return {
      now,
      me: { email: user.email, displayName: user.displayName, isOwner },
      tasks: tasks.map(toTaskDto),
      habits: habits.map((h) => ({
        ...toHabitDto(h),
        progress: progress.get(h.id)!,
      })),
      blocks: blocks.map(toBlockDto),
      hours: upgradeHours(row.hours as unknown as Hours),
      settings,
      plan,
      google: {
        configured: GoogleService.configured(),
        connected,
        error: GoogleService.error(userId) ?? calendarError,
        calendars,
        redirectUri: GoogleService.redirectUri(),
      },
      helpers: {
        voice: VoiceService.configured(),
        reader: ReaderService.configured(),
      },
      // Backups describe the server, not one person's plan.
      backup: isOwner ? new BackupsService().status() : null,
    };
  }
}

export default StateService;
