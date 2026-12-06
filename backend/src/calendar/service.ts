// The user's calendar, at Google or at Microsoft: keeping access, reading busy
// time, and writing blocks as events. A person's calendar is where they sign
// in. What differs between the two is behind CalendarApi, in
// google/calendar.ts and microsoft/calendar.ts. Signing in is in
// auth/service.ts.
import type { User } from '@prisma/client';
import { configured, type Provider, type Tokens } from '../auth/oauth.js';
import { googleCalendar } from '../google/calendar.js';
import { outlookCalendar } from '../microsoft/calendar.js';
import type { Interval } from '../scheduler/scheduler.js';
import SettingsService from '../settings/service.js';
import { config } from '../utils/env.js';
import dbClient, { Db, toJson, withTx } from '../utils/prisma.js';
import { toCalendarEvent } from './events.js';
import type { CalendarApi, CalendarBackend, CalendarInfo } from './types.js';

// Kept in memory for each user. Both are safe to lose on a restart.
/** The last thing that went wrong talking to the calendar, shown in the app. */
const lastError = new Map<string, string>();
/** The last good answer about busy time, used when the calendar cannot be reached. */
const busyCache = new Map<string, Interval[]>();

export type Backends = Record<Provider, CalendarBackend>;
const BACKENDS: Backends = {
  google: googleCalendar,
  microsoft: outlookCalendar,
};

/** Where a user's calendar is: with the provider they sign in with. */
export const providerOf = (user: Pick<User, 'microsoftId'>): Provider =>
  user.microsoftId ? 'microsoft' : 'google';

/**
 * Keep tokens a provider has just refreshed. Refresh tokens are not always
 * sent again, so they are merged into what is stored. Nothing is saved for a
 * user who has disconnected in the meantime.
 */
async function mergeTokens(userId: string, tokens: Tokens): Promise<void> {
  const account = await dbClient.calendarAccount.findUnique({
    where: { userId },
  });
  if (!account) return;
  const { id_token: _who, ...fresh } = tokens;
  await dbClient.calendarAccount.update({
    where: { userId },
    data: { tokens: toJson({ ...(account.tokens as object), ...fresh }) },
  });
}

class CalendarService {
  constructor(
    private db: Db = dbClient,
    private backends: Backends = BACKENDS
  ) {}

  static error(userId: string): string | null {
    return lastError.get(userId) ?? null;
  }

  /** Forget what is kept in memory for a user who is gone. */
  static forget(userId: string): void {
    lastError.delete(userId);
    busyCache.delete(userId);
  }

  async provider(userId: string): Promise<Provider> {
    return providerOf(
      await this.db.user.findUniqueOrThrow({
        where: { id: userId },
        select: { microsoftId: true },
      })
    );
  }

  /** The stored access and where it is, if there is any the server can use. */
  private async account(userId: string) {
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: { microsoftId: true, calendarAccount: true },
    });
    if (!user?.calendarAccount) return null;
    const provider = providerOf(user);
    if (!configured(provider)) return null;
    return { provider, ...user.calendarAccount };
  }

  /** A client signed in as the user. Refreshed tokens are saved as they arrive. */
  private async client(userId: string) {
    const account = await this.account(userId);
    if (!account) return null;
    const backend = this.backends[account.provider];
    const api = backend.api(account.tokens as Tokens, (tokens) =>
      mergeTokens(userId, tokens)
    );
    return { api, backend, calendarId: account.calendarId };
  }

  async connected(userId: string): Promise<boolean> {
    return (await this.account(userId)) !== null;
  }

  /**
   * Keep the tokens of a sign-in, so the calendar can be used. Google sends
   * the refresh token only on first consent, so new tokens are merged into
   * what is stored. Without a refresh token, old or new, nothing is stored:
   * access would end within the hour. Returns whether the user is connected.
   */
  async saveTokens(userId: string, tokens: Tokens): Promise<boolean> {
    const existing = await this.db.calendarAccount.findUnique({
      where: { userId },
    });
    const merged = { ...((existing?.tokens ?? {}) as Tokens), ...tokens };
    // The ID token says who signed in. It has done its job and is not kept.
    delete merged.id_token;
    if (!merged.refresh_token) return false;
    await this.db.calendarAccount.upsert({
      where: { userId },
      create: { userId, tokens: toJson(merged) },
      update: { tokens: toJson(merged) },
    });
    lastError.delete(userId);
    return true;
  }

  /** The token to hand back to the provider to end a user's grant, if one is stored. */
  async grant(
    userId: string
  ): Promise<{ provider: Provider; token: string } | null> {
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: { microsoftId: true, calendarAccount: true },
    });
    const tokens = (user?.calendarAccount?.tokens ?? {}) as Tokens;
    const token = tokens.refresh_token ?? tokens.access_token;
    return user && token ? { provider: providerOf(user), token } : null;
  }

  /**
   * Stop using the user's calendar. Their account and sign-in stay. A later
   * sign-in does not quietly connect the calendar again: see calendarSync.
   */
  async disconnect(userId: string): Promise<void> {
    await withTx(this.db, async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { calendarSync: false },
      });
      await new CalendarService(tx, this.backends).dropAccess(userId);
    });
  }

  /**
   * Forget the stored access and every event id that came with it. Events
   * already on the calendar stay there; local blocks forget them, and are
   * written afresh to whatever calendar is connected next.
   */
  async dropAccess(userId: string): Promise<void> {
    await withTx(this.db, async (tx) => {
      await tx.calendarAccount.deleteMany({ where: { userId } });
      await tx.block.updateMany({
        where: { userId },
        data: { eventId: null, synced: false },
      });
      await tx.pendingEventDelete.deleteMany({ where: { userId } });
    });
    CalendarService.forget(userId);
  }

  /**
   * The user's calendars, apart from the one Dayloop made, to choose busy
   * time from. Empty when they cannot be listed; the error is kept to show.
   */
  async listCalendars(userId: string): Promise<CalendarInfo[]> {
    const c = await this.client(userId);
    if (!c) return [];
    try {
      return (await c.api.calendars()).filter((x) => x.id !== c.calendarId);
    } catch (e) {
      lastError.set(userId, c.backend.describe(e));
      return [];
    }
  }

  private async ensureCalendar(
    userId: string,
    api: CalendarApi,
    calendarId: string | null
  ): Promise<string> {
    if (calendarId) return calendarId;
    const { zone } = await new SettingsService(this.db).get(userId);
    const id = await api.createCalendar(config.calendarName, zone);
    await this.db.calendarAccount.update({
      where: { userId },
      data: { calendarId: id },
    });
    return id;
  }

  /** Busy time from the calendars the user chose. Falls back to the last good answer. */
  async fetchBusy(
    userId: string,
    from: number,
    to: number
  ): Promise<Interval[]> {
    const c = await this.client(userId);
    if (!c) return [];
    try {
      const { busyCalendars: ids, zone } = await new SettingsService(
        this.db
      ).get(userId);
      const out = ids.length ? await c.api.busy(ids, from, to, zone) : [];
      lastError.delete(userId);
      busyCache.set(userId, out);
      return out;
    } catch (e) {
      lastError.set(userId, c.backend.describe(e));
      return (busyCache.get(userId) ?? []).filter((b) => b.end > from);
    }
  }

  /** Push local changes to the calendar: delete removed blocks, create or update the rest. */
  async syncEvents(userId: string): Promise<void> {
    const c = await this.client(userId);
    if (!c) return;
    const { api } = c;
    try {
      const calendarId = await this.ensureCalendar(userId, api, c.calendarId);
      const { reminderMin } = await new SettingsService(this.db).get(userId);

      const deletes = await this.db.pendingEventDelete.findMany({
        where: { userId },
      });
      for (const d of deletes) {
        await api.deleteEvent(calendarId, d.eventId);
        await this.db.pendingEventDelete.deleteMany({
          where: { userId, id: d.id },
        });
      }

      const dirty = await this.db.block.findMany({
        where: { userId, synced: false },
        orderBy: { start: 'asc' },
        select: { id: true },
      });
      for (const { id } of dirty) {
        // Read the block now, not when the list was made: the calls to the
        // calendar for the blocks before it take time, and it may have
        // changed since.
        const b = await this.db.block.findFirst({
          where: { userId, id },
          include: { task: true },
        });
        if (!b || b.synced) continue;
        const event = toCalendarEvent(b, b.task, reminderMin);
        let eventId = b.eventId;
        if (eventId && !(await api.updateEvent(calendarId, eventId, event))) {
          eventId = null; // deleted by hand in the calendar: recreate it
        }
        if (!eventId) eventId = await api.insertEvent(calendarId, event);
        // While we were talking to the calendar the block may have changed
        // again or been replanned away. It only counts as synced if it is
        // still as sent.
        const asSent = await this.db.block.updateMany({
          where: {
            userId,
            id: b.id,
            start: b.start,
            end: b.end,
            status: b.status,
          },
          data: { eventId, synced: true },
        });
        if (asSent.count) continue;
        const changed = await this.db.block.updateMany({
          where: { userId, id: b.id },
          data: { eventId },
        });
        if (!changed.count) {
          await this.db.pendingEventDelete.createMany({
            data: [{ userId, eventId }],
            skipDuplicates: true,
          });
        }
      }
      lastError.delete(userId);
    } catch (e) {
      lastError.set(userId, c.backend.describe(e));
    }
  }
}

export default CalendarService;
