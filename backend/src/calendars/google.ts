// Reading a linked Google account's calendars.
import { calendar as gcal, type calendar_v3 } from '@googleapis/calendar';
import type { Credentials } from 'google-auth-library';
import { DateTime } from 'luxon';
import { oauthClient } from '../google/oauth.js';
import type { CalendarReader, RemoteCalendar, RemoteEvent } from './types.js';

const TIMEOUT_MS = 20_000;

/** A day with no time, "YYYY-MM-DD", as the moment it begins for the user. */
const dayStart = (date: string, zone: string) =>
  DateTime.fromISO(date, { zone }).startOf('day').toMillis();

/** One event as Google sends it, or null for one that is not to be shown. */
export function toEvent(
  e: calendar_v3.Schema$Event,
  zone: string
): RemoteEvent | null {
  if (e.status === 'cancelled') return null;
  // Where someone is working that day is not something they are doing.
  if (e.eventType === 'workingLocation') return null;
  // Dayloop's own blocks are on the plan already.
  if (e.extendedProperties?.private?.dayloopBlock) return null;
  if (e.attendees?.some((a) => a.self && a.responseStatus === 'declined')) {
    return null;
  }
  const allDay = !!e.start?.date;
  const at = (t?: calendar_v3.Schema$EventDateTime) =>
    t?.date ? dayStart(t.date, zone) : Date.parse(t?.dateTime ?? '');
  const start = at(e.start);
  const end = at(e.end);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) {
    return null;
  }
  return {
    uid: e.iCalUID ?? e.id ?? '',
    // A calendar shared as free/busy only has times and no titles.
    title:
      e.summary?.trim() || (e.visibility === 'private' ? 'Busy' : 'Untitled'),
    start,
    end,
    allDay,
    busy: e.transparency !== 'transparent',
  };
}

export class GoogleReader implements CalendarReader {
  private api: calendar_v3.Calendar;

  constructor(
    tokens: Credentials,
    /** Keep tokens Google refreshes along the way. */
    save: (tokens: Credentials) => void
  ) {
    const auth = oauthClient();
    auth.setCredentials(tokens);
    auth.on('tokens', save);
    this.api = gcal({ version: 'v3', auth, timeout: TIMEOUT_MS });
  }

  async calendars(): Promise<RemoteCalendar[]> {
    const res = await this.api.calendarList.list({ maxResults: 250 });
    return (res.data.items ?? [])
      .filter((c) => c.id)
      .map((c) => ({
        externalId: c.id!,
        name: c.summaryOverride || c.summary || c.id!,
        color: c.backgroundColor ?? null,
        // Holidays, birthdays, week numbers: "…#holiday@group.v.calendar…".
        background: c.id!.includes('#'),
      }));
  }

  async events(
    calendarId: string,
    from: number,
    to: number,
    zone: string
  ): Promise<RemoteEvent[]> {
    const out: RemoteEvent[] = [];
    let pageToken: string | undefined;
    do {
      const res = await this.api.events.list({
        calendarId,
        timeMin: new Date(from).toISOString(),
        timeMax: new Date(to).toISOString(),
        singleEvents: true,
        maxResults: 2500,
        pageToken,
      });
      for (const item of res.data.items ?? []) {
        const event = toEvent(item, zone);
        if (event) out.push(event);
      }
      pageToken = res.data.nextPageToken ?? undefined;
    } while (pageToken);
    return out;
  }
}
