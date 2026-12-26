// iCloud calendars, over CalDAV, with an app-specific password. Apple has no
// other way in that is open to an app like this one.
import { DAVClient, type DAVCalendar } from 'tsdav';
import { config } from '../utils/env.js';
import { BadRequestError } from '../utils/errors/index.js';
import logger from '../utils/logger.js';
import { eventsIn } from './ical.js';
import type { CalendarReader, RemoteCalendar, RemoteEvent } from './types.js';

const TIMEOUT_MS = 20_000;

export interface IcloudSignIn {
  email: string;
  password: string;
}

/** A server that stops answering does not hold up the others. */
const timed: typeof fetch = (url, init) =>
  fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });

/** Shown when Apple turns the password down. */
export const REFUSED =
  'Apple turned down the app-specific password. Changing your Apple Account password cancels it. Make a new one and connect iCloud again.';

export class IcloudReader implements CalendarReader {
  private client: DAVClient | null = null;
  private found: Promise<DAVCalendar[]> | null = null;

  constructor(private signIn: IcloudSignIn) {}

  private async open(): Promise<DAVClient> {
    if (this.client) return this.client;
    const client = new DAVClient({
      serverUrl: config.icloudUrl,
      credentials: {
        username: this.signIn.email,
        password: this.signIn.password,
      },
      authMethod: 'Basic',
      defaultAccountType: 'caldav',
      fetch: timed,
    });
    try {
      await client.login();
    } catch (e) {
      const message = (e as Error).message;
      throw /invalid credentials|401|403/i.test(message)
        ? new BadRequestError(REFUSED)
        : new Error(`iCloud did not answer: ${message}`);
    }
    return (this.client = client);
  }

  private list(): Promise<DAVCalendar[]> {
    this.found ??= this.open().then((c) => c.fetchCalendars());
    return this.found;
  }

  async calendars(): Promise<RemoteCalendar[]> {
    return (
      (await this.list())
        // Reminders lists are calendars too, that hold no events.
        .filter((c) => !c.components || c.components.includes('VEVENT'))
        .map((c) => ({
          externalId: c.url,
          name:
            (typeof c.displayName === 'string' && c.displayName.trim()) ||
            'Calendar',
          color:
            /^#[0-9a-f]{6}/i.exec(String(c.calendarColor ?? ''))?.[0] ?? null,
          background: false,
        }))
    );
  }

  async events(
    calendarId: string,
    from: number,
    to: number,
    zone: string
  ): Promise<RemoteEvent[]> {
    const calendar = (await this.list()).find((c) => c.url === calendarId);
    if (!calendar) return [];
    const client = await this.open();
    const objects = await client.fetchCalendarObjects({
      calendar,
      timeRange: {
        start: new Date(from).toISOString(),
        end: new Date(to).toISOString(),
      },
      // iCloud's addresses for events do not all end in .ics.
      urlFilter: () => true,
    });
    const mine = [this.signIn.email.toLowerCase()];
    return objects.flatMap((o) => {
      if (!o.data) return [];
      try {
        return eventsIn(String(o.data), from, to, zone, mine);
      } catch (e) {
        // One event that cannot be read does not hide the rest.
        logger.warn(`An iCloud event was skipped: ${(e as Error).message}`);
        return [];
      }
    });
  }
}
