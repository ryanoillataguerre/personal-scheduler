// The calendars Dayloop reads: any number of Google accounts, and iCloud.
// Their events are copied into the database by a reading every few minutes.
// Planning and the app use the copy, so neither waits for anyone's server, and
// an account that stops answering keeps what was last known about it.
import type { CalendarAccount, CalendarUse } from '@prisma/client';
import type { Credentials } from 'google-auth-library';
import { DateTime } from 'luxon';
import { googleOAuth, type GoogleOAuth } from '../google/oauth.js';
import type { Interval } from '../scheduler/scheduler.js';
import SettingsService from '../settings/service.js';
import { BadRequestError, NotFoundError } from '../utils/errors/index.js';
import logger from '../utils/logger.js';
import dbClient, { Db, withTx } from '../utils/prisma.js';
import { decrypt, encrypt } from '../utils/secrets.js';
import { GoogleReader } from './google.js';
import { IcloudReader, type IcloudSignIn } from './icloud.js';
import {
  toAccountDto,
  toEventDto,
  type CalendarAccountDto,
  type CalendarReader,
  type EventDto,
  type RemoteCalendar,
} from './types.js';

const DAY = 86_400_000;
/** How far back a calendar is read the first time. After that, one day. */
const HISTORY_DAYS = 60;
/** Read at least this far ahead, however short the plan is. */
const AHEAD_DAYS = 28;

/** Makes the reader for an account. Replaced in tests. */
export type OpenReader = (account: CalendarAccount) => CalendarReader;

const openReader: OpenReader = (account) => {
  if (account.provider === 'Icloud') {
    return new IcloudReader(decrypt<IcloudSignIn>(account.secret));
  }
  const tokens = decrypt<Credentials>(account.secret);
  return new GoogleReader(tokens, (fresh) => {
    // Google sends the refresh token only once, so the new ones are added to it.
    Object.assign(tokens, fresh);
    void dbClient.calendarAccount
      .updateMany({
        where: { id: account.id },
        data: { secret: encrypt(tokens) },
      })
      .catch((e) => logger.error('Saving refreshed Google tokens failed:', e));
  });
};

/** What went wrong, in words to show in the app. */
function describe(e: unknown): string {
  const err = e as {
    message?: string;
    response?: { data?: { error?: unknown; error_description?: string } };
  };
  if (err.response?.data?.error === 'invalid_grant') {
    return 'Google access ended. Connect the account again. If this happens every week, the Google Cloud app is still in Testing: publish it.';
  }
  if (/encrypted value|unable to authenticate data/i.test(err.message ?? '')) {
    return "The stored sign-in can't be read since the server's keys changed. Connect the account again.";
  }
  return err.response?.data?.error_description || err.message || String(e);
}

// One reading at a time for each account. A second one asked for joins it.
const reading = new Map<string, Promise<void>>();

class CalendarsService {
  constructor(
    private db: Db = dbClient,
    private oauth: GoogleOAuth = googleOAuth,
    private open: OpenReader = openReader
  ) {}

  async accounts(userId: string): Promise<CalendarAccountDto[]> {
    const rows = await this.db.calendarAccount.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
      include: { calendars: { orderBy: [{ name: 'asc' }, { id: 'asc' }] } },
    });
    return rows.map(toAccountDto);
  }

  /** Everyone who has an account to read. */
  async userIds(): Promise<string[]> {
    const rows = await this.db.calendarAccount.findMany({
      distinct: ['userId'],
      select: { userId: true },
    });
    return rows.map((r) => r.userId);
  }

  /**
   * What is on the calendars between two times, in time order. An event that
   * is on several of them, as an invitation is, comes once.
   */
  async events(userId: string, from: number, to: number): Promise<EventDto[]> {
    const rows = await this.db.calendarEvent.findMany({
      where: {
        start: { lt: new Date(to) },
        end: { gt: new Date(from) },
        calendar: { use: { not: 'Off' }, account: { userId } },
      },
      include: { calendar: { select: { use: true } } },
      orderBy: [{ start: 'asc' }, { end: 'desc' }, { id: 'asc' }],
    });
    const seen = new Map<string, EventDto>();
    for (const row of rows) {
      const event = toEventDto(row);
      const key = row.uid ? `${row.uid} ${event.start}` : row.id;
      const same = seen.get(key);
      if (!same || (event.blocks && !same.blocks)) seen.set(key, event);
    }
    return [...seen.values()].sort((a, b) => a.start - b.start);
  }

  /** The time nothing may be planned over. */
  async busy(userId: string, from: number, to: number): Promise<Interval[]> {
    return (await this.events(userId, from, to))
      .filter((e) => e.blocks)
      .map(({ start, end }) => ({ start, end }));
  }

  /**
   * Whether the account someone signs in with is one of these. Its busy time
   * then comes from here, and Google's free/busy need not be asked.
   */
  async coversSignIn(userId: string): Promise<boolean> {
    const user = await this.db.user.findUnique({ where: { id: userId } });
    if (!user?.googleSub) return false;
    return (
      (await this.db.calendarAccount.count({
        where: { userId, provider: 'Google', externalId: user.googleSub },
      })) > 0
    );
  }

  /**
   * Add a Google account, or connect one again. It need not be the one signed
   * in with, and it never changes who is signed in.
   */
  async linkGoogle(userId: string, code: string): Promise<void> {
    const { identity, tokens, eventsGranted } = await this.oauth
      .exchange(code)
      .catch((e) => {
        logger.warn(`Linking a Google account failed: ${(e as Error).message}`);
        throw new BadRequestError('Google did not connect. Try again.');
      });
    if (!eventsGranted) {
      throw new BadRequestError(
        'Google connected, but without the calendar boxes ticked. Try again and leave them ticked.'
      );
    }
    if (!tokens.refresh_token) {
      throw new BadRequestError(
        'Google did not give lasting access. Try again.'
      );
    }
    const { access_token, refresh_token, expiry_date } = tokens;
    await this.connect(userId, 'Google', identity.sub, identity.email, {
      access_token,
      refresh_token,
      expiry_date,
    });
  }

  /** Add iCloud. Nothing is kept unless Apple accepts the password. */
  async linkIcloud(
    userId: string,
    email: unknown,
    password: unknown
  ): Promise<void> {
    const address = String(email ?? '')
      .trim()
      .toLowerCase();
    const secret = String(password ?? '').trim();
    if (!/^\S+@\S+$/.test(address) || address.length > 200) {
      throw new BadRequestError('Enter the email of your Apple Account.');
    }
    // Shown as xxxx-xxxx-xxxx-xxxx. Anything else is most likely the real
    // password, which Apple would refuse and Dayloop should not be given.
    if (!/^[a-z]{4}(-?[a-z]{4}){3}$/i.test(secret)) {
      throw new BadRequestError(
        "That isn't an app-specific password. It looks like abcd-efgh-ijkl-mnop, and you make one at account.apple.com."
      );
    }
    const signIn: IcloudSignIn = { email: address, password: secret };
    await this.connect(userId, 'Icloud', address, address, signIn);
  }

  /** Try a sign-in, and keep it and its calendars if it works. */
  private async connect(
    userId: string,
    provider: CalendarAccount['provider'],
    externalId: string,
    address: string,
    signIn: object
  ): Promise<void> {
    const secret = encrypt(signIn);
    let remote: RemoteCalendar[];
    try {
      remote = await this.open({
        id: '',
        userId,
        provider,
        externalId,
        address,
        secret,
        error: null,
        readAt: null,
        createdAt: new Date(),
      }).calendars();
    } catch (e) {
      logger.warn(`Connecting a calendar account failed: ${describe(e)}`);
      throw e instanceof BadRequestError
        ? e
        : new BadRequestError(`That didn't connect. ${describe(e)}`);
    }
    const account = await this.db.calendarAccount.upsert({
      where: {
        userId_provider_externalId: { userId, provider, externalId },
      },
      create: { userId, provider, externalId, address, secret },
      update: { address, secret, error: null },
    });
    await this.saveCalendars(account, remote);
    await this.read(account.id);
  }

  /**
   * Bring the list of an account's calendars up to date. A new one blocks
   * time until told otherwise, unless it is one like public holidays. For the
   * account signed in with, what was ticked in Settings before is kept.
   */
  private async saveCalendars(
    account: CalendarAccount,
    remote: RemoteCalendar[]
  ): Promise<void> {
    const { userId, id: accountId } = account;
    const own = await this.db.googleAccount.findUnique({ where: { userId } });
    const user = await this.db.user.findUniqueOrThrow({
      where: { id: userId },
    });
    const { busyCalendars } = await new SettingsService(this.db).get(userId);
    const signedInWith =
      account.provider === 'Google' && account.externalId === user.googleSub;
    const useFor = (c: RemoteCalendar): CalendarUse => {
      if (signedInWith) {
        const primary =
          c.externalId.toLowerCase() === account.address.toLowerCase();
        const ticked =
          busyCalendars.includes(c.externalId) ||
          (primary && busyCalendars.includes('primary'));
        return ticked ? 'Blocks' : 'Shown';
      }
      return c.background ? 'Shown' : 'Blocks';
    };
    // The calendar Dayloop writes to is the plan itself.
    const wanted = remote.filter((c) => c.externalId !== own?.calendarId);
    await withTx(this.db, async (tx) => {
      const have = await tx.calendar.findMany({ where: { accountId } });
      // An empty answer is more likely a slip than every calendar deleted.
      if (!wanted.length && have.length) return;
      const byId = new Map(have.map((c) => [c.externalId, c]));
      for (const c of wanted) {
        const old = byId.get(c.externalId);
        byId.delete(c.externalId);
        const { externalId, name, color } = c;
        if (!old) {
          await tx.calendar.create({
            data: { accountId, externalId, name, color, use: useFor(c) },
          });
        } else if (old.name !== name || old.color !== color) {
          await tx.calendar.update({
            where: { id: old.id },
            data: { name, color },
          });
        }
      }
      await tx.calendar.deleteMany({
        where: { id: { in: [...byId.values()].map((c) => c.id) } },
      });
    });
  }

  /** Read every account of a user. One that fails does not stop the others. */
  async refresh(userId: string, now = Date.now()): Promise<void> {
    const rows = await this.db.calendarAccount.findMany({
      where: { userId },
      select: { id: true },
    });
    await Promise.all(rows.map((a) => this.read(a.id, now)));
  }

  /** Read one account. Failing is recorded on it, and is not an error here. */
  private read(accountId: string, now = Date.now()): Promise<void> {
    const running = reading.get(accountId);
    if (running) return running;
    const mine = this.readOnce(accountId, now).finally(() =>
      reading.delete(accountId)
    );
    reading.set(accountId, mine);
    return mine;
  }

  private async readOnce(accountId: string, now: number): Promise<void> {
    const account = await this.db.calendarAccount.findUnique({
      where: { id: accountId },
    });
    if (!account) return;
    try {
      const { zone, horizonDays } = await new SettingsService(this.db).get(
        account.userId
      );
      const reader = this.open(account);
      await this.saveCalendars(account, await reader.calendars());
      const calendars = await this.db.calendar.findMany({
        where: { accountId, use: { not: 'Off' } },
      });
      const day = DateTime.fromMillis(now, { zone }).startOf('day').toMillis();
      const to = day + (Math.max(horizonDays, AHEAD_DAYS) + 1) * DAY;
      const failed: string[] = [];
      for (const c of calendars) {
        // From the last reading, so a gap is filled in, plus a day for late
        // changes. What is older stays as it was.
        const since = c.readAt
          ? Math.min(c.readAt.getTime(), now)
          : day - HISTORY_DAYS * DAY;
        const from = Math.max(since - DAY, day - HISTORY_DAYS * DAY);
        try {
          const events = await reader.events(c.externalId, from, to, zone);
          await withTx(this.db, async (tx) => {
            await tx.calendarEvent.deleteMany({
              where: { calendarId: c.id, end: { gt: new Date(from) } },
            });
            await tx.calendarEvent.createMany({
              data: events.map((e) => ({
                calendarId: c.id,
                uid: e.uid.slice(0, 500),
                title: e.title.slice(0, 500),
                start: new Date(e.start),
                end: new Date(e.end),
                allDay: e.allDay,
                busy: e.busy,
              })),
            });
            await tx.calendar.update({
              where: { id: c.id },
              data: { readAt: new Date(now) },
            });
          });
        } catch (e) {
          logger.warn(`Reading a calendar failed: ${describe(e)}`);
          failed.push(c.name);
          if (failed.length === calendars.length) throw e;
        }
      }
      await this.db.calendarAccount.updateMany({
        where: { id: accountId },
        data: failed.length
          ? { error: `Couldn't read ${failed.join(', ')}.` }
          : { error: null, readAt: new Date(now) },
      });
    } catch (e) {
      logger.warn(`Reading a calendar account failed: ${describe(e)}`);
      // updateMany, so an account removed in the meantime is not an error.
      await this.db.calendarAccount.updateMany({
        where: { id: accountId },
        data: { error: describe(e).slice(0, 500) },
      });
    }
  }

  /** Set what a calendar is used for. */
  async setUse(userId: string, id: string, use: unknown): Promise<void> {
    const to = { blocks: 'Blocks', shown: 'Shown', off: 'Off' }[String(use)] as
      CalendarUse | undefined;
    if (!to) throw new BadRequestError('Pick what the calendar is used for.');
    const calendar = await this.db.calendar.findFirst({
      where: { id, account: { userId } },
    });
    if (!calendar) throw new NotFoundError('No such calendar.');
    await this.db.calendar.update({ where: { id }, data: { use: to } });
    // One that was off has not been kept up to date.
    if (calendar.use === 'Off' && to !== 'Off') {
      await reading.get(calendar.accountId);
      await this.read(calendar.accountId);
    }
  }

  /** Forget an account, its sign-in and its events. Nothing at the provider changes. */
  async remove(userId: string, id: string): Promise<void> {
    const account = await this.db.calendarAccount.findFirst({
      where: { id, userId },
    });
    if (!account) throw new NotFoundError('No such account.');
    await this.db.calendarAccount.delete({ where: { id } });
    if (account.provider !== 'Google') return;
    // Taking back the grant takes it from everything that uses this Google
    // account here, signing in included, so only when nothing else does.
    const sub = account.externalId;
    const used =
      (await this.db.calendarAccount.count({
        where: { provider: 'Google', externalId: sub },
      })) + (await this.db.user.count({ where: { googleSub: sub } }));
    if (used) return;
    try {
      const { refresh_token } = decrypt<Credentials>(account.secret);
      if (refresh_token) await this.oauth.revoke(refresh_token);
    } catch (e) {
      logger.warn(`Revoking a Google grant failed: ${(e as Error).message}`);
    }
  }
}

export default CalendarsService;
