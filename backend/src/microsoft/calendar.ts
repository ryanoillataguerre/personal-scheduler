// Outlook calendars, through Microsoft Graph: reading busy time, and writing
// blocks as events. What is the same for every provider is in
// calendar/service.ts.
//
// Graph's calendar permission is broad: it could read and change every
// event. Dayloop holds itself to what Google's narrow scopes allow. It reads
// only the times of events and whether they show as busy, never their
// titles or anything else, and it writes only to the calendar it made.
import { DateTime } from 'luxon';
import type { Tokens } from '../auth/oauth.js';
import type {
  CalendarApi,
  CalendarBackend,
  CalendarEvent,
  CalendarInfo,
} from '../calendar/types.js';
import type { Interval } from '../scheduler/scheduler.js';
import logger from '../utils/logger.js';
import { refreshTokens, TokenError } from './oauth.js';

const GRAPH = 'https://graph.microsoft.com/v1.0';

/** An access token this close to its end is renewed first. */
const RENEW_MS = 2 * 60_000;

/** Graph said no. `code` is its error code, such as ErrorItemNotFound. */
export class GraphError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string
  ) {
    super(message);
    this.name = 'GraphError';
  }
}

/** How an event's time comes back. Times are asked for in UTC. */
interface GraphTime {
  dateTime?: string;
  timeZone?: string;
}

/** The only fields of someone's events Dayloop asks Graph for. */
export interface GraphEvent {
  start?: GraphTime;
  end?: GraphTime;
  isAllDay?: boolean;
  showAs?: string;
  isCancelled?: boolean;
  responseStatus?: { response?: string };
}
const EVENT_FIELDS = 'start,end,isAllDay,showAs,isCancelled,responseStatus';

/** Events that leave the time free, as Outlook shows them to others. */
const FREE = new Set(['free', 'workingElsewhere']);

/**
 * An event's start or end. An all-day event has no time of its own: Graph
 * gives it midnight on its dates, in whatever zone was asked for. Its dates
 * are what count, as whole days in the user's zone.
 */
const toMillis = (
  t: GraphTime | undefined,
  allDay: boolean,
  userZone: string
): number | null => {
  if (!t?.dateTime) return null;
  const ms = allDay
    ? DateTime.fromISO(t.dateTime.slice(0, 10), { zone: userZone }).toMillis()
    : DateTime.fromISO(t.dateTime, {
        zone: !t.timeZone || t.timeZone === 'UTC' ? 'utc' : t.timeZone,
      }).toMillis();
  return Number.isFinite(ms) ? ms : null;
};

/** The busy time in a list of events: what is not free, cancelled or declined. */
export function busyFrom(events: GraphEvent[], userZone: string): Interval[] {
  const out: Interval[] = [];
  for (const e of events) {
    if (e.isCancelled || FREE.has(e.showAs ?? '')) continue;
    if (e.responseStatus?.response === 'declined') continue;
    const allDay = e.isAllDay === true;
    const start = toMillis(e.start, allDay, userZone);
    const end = toMillis(e.end, allDay, userZone);
    if (start !== null && end !== null && end > start) out.push({ start, end });
  }
  return out;
}

/** "2026-12-07T17:00:00", for Graph with timeZone UTC. */
const utc = (d: Date) => d.toISOString().slice(0, 19);

/** What a block looks like as an Outlook event. */
export function outlookEvent(e: CalendarEvent) {
  return {
    subject: e.title,
    body: { contentType: 'text', content: e.description },
    start: { dateTime: utc(e.start), timeZone: 'UTC' },
    end: { dateTime: utc(e.end), timeZone: 'UTC' },
    isReminderOn: e.reminderMin !== null,
    reminderMinutesBeforeStart: e.reminderMin ?? 0,
  };
}

const path = (id: string) => encodeURIComponent(id);

interface Deps {
  fetch: typeof fetch;
  refresh: (refreshToken: string) => Promise<Tokens>;
  now: () => number;
}

/** One user's Outlook calendars. Renews its access token as it goes. */
export class OutlookApi implements CalendarApi {
  private renewing: Promise<string> | null = null;

  constructor(
    private tokens: Tokens,
    private save: (tokens: Tokens) => Promise<void>,
    private deps: Deps = {
      fetch: (...args) => fetch(...args),
      refresh: (token) => refreshTokens(token),
      now: Date.now,
    }
  ) {}

  /** A good access token, renewed first if it has ended or is about to. */
  private async accessToken(renew = false): Promise<string> {
    const { access_token, expiry_date } = this.tokens;
    const fresh = (expiry_date ?? 0) > this.deps.now() + RENEW_MS;
    if (access_token && fresh && !renew) return access_token;
    // Calls made at once share one renewal.
    this.renewing ??= this.renew().finally(() => {
      this.renewing = null;
    });
    return this.renewing;
  }

  private async renew(): Promise<string> {
    const refresh = this.tokens.refresh_token;
    if (!refresh) {
      throw new TokenError('invalid_grant', 'No refresh token is stored.');
    }
    const fresh = await this.deps.refresh(refresh);
    this.tokens = { ...this.tokens, ...fresh };
    await this.save(fresh).catch((e) =>
      logger.error('Saving refreshed Microsoft tokens failed:', e)
    );
    return fresh.access_token!;
  }

  /** Call Graph. A 401 renews the token and tries once more. */
  private async call<T>(method: string, url: string, body?: unknown) {
    const send = async (token: string) =>
      this.deps.fetch(url.startsWith(GRAPH) ? url : GRAPH + url, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          // Event times come back in UTC, whatever the calendar's zone.
          Prefer: 'outlook.timezone="UTC"',
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    let res = await send(await this.accessToken());
    if (res.status === 401) res = await send(await this.accessToken(true));
    const json = res.status === 204 ? null : await res.json().catch(() => null);
    if (!res.ok) {
      const error = (json as { error?: { code?: string; message?: string } })
        ?.error;
      throw new GraphError(
        res.status,
        error?.code ?? '',
        error?.message || `Microsoft Graph answered ${res.status}.`
      );
    }
    return json as T;
  }

  /** Every page of a list. Only Graph's own next-page links are followed. */
  private async list<T>(url: string): Promise<T[]> {
    const out: T[] = [];
    let next: string | undefined = url;
    while (next) {
      const page: { value?: T[]; '@odata.nextLink'?: string } = await this.call(
        'GET',
        next
      );
      out.push(...(page.value ?? []));
      const link = page['@odata.nextLink'];
      next = link?.startsWith(`${GRAPH}/`) ? link : undefined;
    }
    return out;
  }

  async calendars(): Promise<CalendarInfo[]> {
    const all = await this.list<{
      id: string;
      name?: string;
      isDefaultCalendar?: boolean;
    }>('/me/calendars?$select=id,name,isDefaultCalendar&$top=100');
    return all.map((c) => ({
      id: c.id,
      name: c.name || c.id,
      primary: !!c.isDefaultCalendar,
    }));
  }

  /**
   * Outlook refuses two calendars with one name. After a disconnect and
   * connect, the Dayloop calendar from before is still there: use it again.
   * Outlook calendars have no time zone of their own, so `zone` is not needed.
   */
  async createCalendar(name: string): Promise<string> {
    const all = await this.list<{
      id: string;
      name?: string;
      canEdit?: boolean;
    }>('/me/calendars?$select=id,name,canEdit&$top=100');
    const mine = all.find((c) => c.name === name && c.canEdit);
    if (mine) return mine.id;
    const made = await this.call<{ id: string }>('POST', '/me/calendars', {
      name,
    });
    return made.id;
  }

  /**
   * A chosen calendar that is gone, or no longer shared with the user, is
   * left out and the rest still count, as Google's free/busy does. Anything
   * else fails the whole answer, so the last good one is used instead.
   */
  async busy(calendarIds: string[], from: number, to: number, zone: string) {
    const range = new URLSearchParams({
      startDateTime: new Date(from).toISOString(),
      endDateTime: new Date(to).toISOString(),
      $select: EVENT_FIELDS,
      $top: '500',
    });
    const events: GraphEvent[] = [];
    for (const id of calendarIds) {
      const where =
        id === 'primary' ? '/me/calendar' : `/me/calendars/${path(id)}`;
      try {
        events.push(
          ...(await this.list<GraphEvent>(`${where}/calendarView?${range}`))
        );
      } catch (e) {
        if (!(
          e instanceof GraphError &&
          (e.status === 404 || e.status === 403)
        )) {
          throw e;
        }
        logger.warn(`Outlook calendar left out of busy time: ${e.message}`);
      }
    }
    return busyFrom(events, zone);
  }

  async insertEvent(calendarId: string, event: CalendarEvent) {
    const made = await this.call<{ id: string }>(
      'POST',
      `/me/calendars/${path(calendarId)}/events`,
      outlookEvent(event)
    );
    return made.id;
  }

  async updateEvent(
    _calendarId: string,
    eventId: string,
    event: CalendarEvent
  ) {
    try {
      await this.call(
        'PATCH',
        `/me/events/${path(eventId)}`,
        outlookEvent(event)
      );
      return true;
    } catch (e) {
      if (e instanceof GraphError && e.status === 404) return false;
      throw e;
    }
  }

  async deleteEvent(_calendarId: string, eventId: string) {
    try {
      await this.call('DELETE', `/me/events/${path(eventId)}`);
    } catch (e) {
      if (!(e instanceof GraphError && e.status === 404)) throw e;
    }
  }
}

export const outlookCalendar: CalendarBackend = {
  describe(e) {
    if (e instanceof TokenError && e.code === 'invalid_grant') {
      return 'Outlook Calendar access expired. Connect it again in Settings.';
    }
    return (e as Error)?.message || String(e);
  },

  api(tokens, save) {
    return new OutlookApi(tokens, save);
  },
};
