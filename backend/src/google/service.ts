// Google Calendar: sign-in, reading busy time, and writing blocks as events.
//
// Scopes are deliberately narrow. Dayloop can read when you are busy and can
// manage the one calendar it creates. It cannot read or change your own events.
import { calendar as gcal, type calendar_v3 } from '@googleapis/calendar';
import { OAuth2Client, type Credentials } from 'google-auth-library';
import crypto from 'node:crypto';
import type { Interval } from '../scheduler/scheduler.js';
import SettingsService from '../settings/service.js';
import { config } from '../utils/env.js';
import { BadRequestError } from '../utils/errors/index.js';
import logger from '../utils/logger.js';
import dbClient, { Db, toJson, withTx } from '../utils/prisma.js';
import { eventBody } from './events.js';

const SCOPES = [
  'https://www.googleapis.com/auth/calendar.app.created', // create and manage Dayloop's own calendar
  'https://www.googleapis.com/auth/calendar.freebusy', // see when you are busy, not what the events are
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly', // list calendars to choose from
];

// Kept in memory for each user. All three are safe to lose on a restart.
/** The last thing that went wrong talking to Google, shown in the app. */
const lastError = new Map<string, string>();
/** The last good answer about busy time, used when Google cannot be reached. */
const busyCache = new Map<string, Interval[]>();
/** Sign-ins under way: the `state` value sent to Google, and who it was issued for. */
const pendingStates = new Map<string, { userId: string; expiresAt: number }>();
const STATE_TTL_MS = 10 * 60_000;

function describe(e: unknown): string {
  const err = e as {
    message?: string;
    response?: { data?: { error?: unknown; error_description?: string } };
  };
  const data = err.response?.data;
  if (data?.error === 'invalid_grant') {
    return 'Google sign-in expired. Reconnect in Settings. If this happens weekly, the Google Cloud app is still in Testing: publish it.';
  }
  return data?.error_description || err.message || String(e);
}

const statusOf = (e: unknown) =>
  (e as { code?: number; status?: number }).code ??
  (e as { status?: number }).status;

/** Already gone from the calendar, which is fine. */
const isGone = (e: unknown) => statusOf(e) === 404 || statusOf(e) === 410;

export interface CalendarInfo {
  id: string;
  name: string;
  primary: boolean;
}

class GoogleService {
  constructor(private db: Db = dbClient) {}

  /** Whether the server has an OAuth client to sign people in with. */
  static configured(): boolean {
    return config.googleClientId !== '' && config.googleClientSecret !== '';
  }

  /** Where Google sends people back to. Must match the OAuth client's redirect URI. */
  static redirectUri(): string {
    return `${config.baseUrl}/oauth/callback`;
  }

  static error(userId: string): string | null {
    return lastError.get(userId) ?? null;
  }

  async connected(userId: string): Promise<boolean> {
    if (!GoogleService.configured()) return false;
    return (await this.db.googleAccount.count({ where: { userId } })) > 0;
  }

  private bareClient(): OAuth2Client {
    return new OAuth2Client({
      clientId: config.googleClientId,
      clientSecret: config.googleClientSecret,
      redirectUri: GoogleService.redirectUri(),
    });
  }

  /** A client signed in as the user. Refreshed tokens are saved as they arrive. */
  private async client(userId: string): Promise<OAuth2Client> {
    const c = this.bareClient();
    const account = await this.db.googleAccount.findUnique({
      where: { userId },
    });
    if (account) c.setCredentials(account.tokens as Credentials);
    c.on('tokens', (tokens) => {
      void mergeTokens(userId, tokens).catch((e) =>
        logger.error('Saving refreshed Google tokens failed:', e)
      );
    });
    return c;
  }

  private async api(userId: string): Promise<calendar_v3.Calendar> {
    return gcal({ version: 'v3', auth: await this.client(userId) });
  }

  /** The Google page to send the user to. Remembers who asked. */
  authUrl(userId: string): string {
    const now = Date.now();
    for (const [state, pending] of pendingStates) {
      if (pending.expiresAt < now) pendingStates.delete(state);
    }
    const state = crypto.randomBytes(16).toString('hex');
    pendingStates.set(state, { userId, expiresAt: now + STATE_TTL_MS });
    return this.bareClient().generateAuthUrl({
      access_type: 'offline',
      prompt: 'consent',
      scope: SCOPES,
      state,
    });
  }

  /**
   * Finish a sign-in Google has sent back. `state` says which user it was
   * started for; that user's id is returned.
   */
  async finishAuth(code: string, state: string): Promise<string> {
    const pending = pendingStates.get(state);
    pendingStates.delete(state);
    if (!pending || pending.expiresAt < Date.now()) {
      throw new BadRequestError(
        'Sign-in link expired. Start again from Settings.'
      );
    }
    const { userId } = pending;
    const { tokens } = await this.bareClient().getToken(code);
    const existing = await this.db.googleAccount.findUnique({
      where: { userId },
    });
    // Google sends the refresh token only once, so merge instead of replacing.
    const merged = toJson({
      ...((existing?.tokens ?? {}) as object),
      ...tokens,
    });
    await this.db.googleAccount.upsert({
      where: { userId },
      create: { userId, tokens: merged },
      update: { tokens: merged },
    });
    lastError.delete(userId);
    return userId;
  }

  async disconnect(userId: string): Promise<void> {
    await withTx(this.db, async (tx) => {
      await tx.googleAccount.deleteMany({ where: { userId } });
      // Events already on the calendar stay there; local blocks forget them.
      await tx.block.updateMany({
        where: { userId },
        data: { eventId: null, synced: false },
      });
      await tx.pendingEventDelete.deleteMany({ where: { userId } });
    });
    lastError.delete(userId);
    busyCache.delete(userId);
  }

  /** The user's calendars, apart from the one Dayloop made, to choose busy time from. */
  async listCalendars(userId: string): Promise<CalendarInfo[]> {
    const api = await this.api(userId);
    const res = await api.calendarList.list({
      minAccessRole: 'freeBusyReader',
      maxResults: 250,
    });
    const account = await this.db.googleAccount.findUnique({
      where: { userId },
    });
    const own = account?.calendarId ?? null;
    return (res.data.items ?? [])
      .filter((c) => c.id && c.id !== own)
      .map((c) => ({
        id: c.id!,
        name: c.summaryOverride || c.summary || c.id!,
        primary: !!c.primary,
      }));
  }

  private async ensureCalendar(
    userId: string,
    api: calendar_v3.Calendar
  ): Promise<string> {
    const account = await this.db.googleAccount.findUnique({
      where: { userId },
    });
    if (account?.calendarId) return account.calendarId;
    const { zone } = await new SettingsService(this.db).get(userId);
    const res = await api.calendars.insert({
      requestBody: { summary: config.calendarName, timeZone: zone },
    });
    const id = res.data.id!;
    await this.db.googleAccount.update({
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
    if (!(await this.connected(userId))) return [];
    try {
      const ids = (await new SettingsService(this.db).get(userId))
        .busyCalendars;
      if (ids.length === 0) {
        busyCache.set(userId, []);
        return [];
      }
      const api = await this.api(userId);
      const res = await api.freebusy.query({
        requestBody: {
          timeMin: new Date(from).toISOString(),
          timeMax: new Date(to).toISOString(),
          items: ids.map((id) => ({ id })),
        },
      });
      const out: Interval[] = [];
      for (const cal of Object.values(res.data.calendars ?? {})) {
        for (const b of cal.busy ?? []) {
          if (b.start && b.end) {
            out.push({ start: Date.parse(b.start), end: Date.parse(b.end) });
          }
        }
      }
      lastError.delete(userId);
      busyCache.set(userId, out);
      return out;
    } catch (e) {
      lastError.set(userId, describe(e));
      return (busyCache.get(userId) ?? []).filter((b) => b.end > from);
    }
  }

  /** Push local changes to Google: delete removed blocks, create or update the rest. */
  async syncEvents(userId: string): Promise<void> {
    if (!(await this.connected(userId))) return;
    try {
      const cal = await this.api(userId);
      const calendarId = await this.ensureCalendar(userId, cal);
      const { reminderMin } = await new SettingsService(this.db).get(userId);

      const deletes = await this.db.pendingEventDelete.findMany({
        where: { userId },
      });
      for (const d of deletes) {
        try {
          await cal.events.delete({ calendarId, eventId: d.eventId });
        } catch (e) {
          if (!isGone(e)) throw e;
        }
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
        // Read the block now, not when the list was made: the calls to Google
        // for the blocks before it take time, and it may have changed since.
        const b = await this.db.block.findFirst({
          where: { userId, id },
          include: { task: true },
        });
        if (!b || b.synced) continue;
        const requestBody = eventBody(b, b.task, reminderMin);
        let eventId = b.eventId;
        if (eventId) {
          try {
            await cal.events.patch({ calendarId, eventId, requestBody });
          } catch (e) {
            if (!isGone(e)) throw e;
            eventId = null; // deleted by hand in the calendar: recreate it
          }
        }
        if (!eventId) {
          const res = await cal.events.insert({ calendarId, requestBody });
          eventId = res.data.id!;
        }
        // While we were talking to Google the block may have changed again or
        // been replanned away. It only counts as synced if it is still as sent.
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
      lastError.set(userId, describe(e));
    }
  }
}

/**
 * Keep tokens Google has just refreshed. Google sends the refresh token only
 * once, so they are merged into what is stored. Nothing is saved for a user
 * who has disconnected in the meantime.
 */
async function mergeTokens(userId: string, tokens: Credentials): Promise<void> {
  const account = await dbClient.googleAccount.findUnique({
    where: { userId },
  });
  if (!account) return;
  await dbClient.googleAccount.update({
    where: { userId },
    data: { tokens: toJson({ ...(account.tokens as object), ...tokens }) },
  });
}

export default GoogleService;
