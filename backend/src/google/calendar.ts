// Google Calendar: reading busy time, and writing blocks as events. What is
// the same for every provider is in calendar/service.ts.
//
// Scopes are deliberately narrow. Dayloop can read when you are busy and can
// manage the one calendar it creates. It cannot read or change your own events.
import { calendar as gcal, type calendar_v3 } from '@googleapis/calendar';
import type { Credentials } from 'google-auth-library';
import type { CalendarBackend, CalendarEvent } from '../calendar/types.js';
import type { Interval } from '../scheduler/scheduler.js';
import logger from '../utils/logger.js';
import { oauthClient } from './oauth.js';

/** What a block looks like as a Google Calendar event. */
export function googleEvent(e: CalendarEvent): calendar_v3.Schema$Event {
  return {
    summary: e.title,
    description: e.description,
    start: { dateTime: e.start.toISOString() },
    end: { dateTime: e.end.toISOString() },
    reminders:
      e.reminderMin === null
        ? { useDefault: false, overrides: [] }
        : {
            useDefault: false,
            overrides: [{ method: 'popup', minutes: e.reminderMin }],
          },
    extendedProperties: {
      private: { dayloopBlock: e.blockId, dayloopTask: e.taskId },
    },
  };
}

const statusOf = (e: unknown) =>
  (e as { code?: number; status?: number }).code ??
  (e as { status?: number }).status;

/** Already gone from the calendar, which is fine. */
const isGone = (e: unknown) => statusOf(e) === 404 || statusOf(e) === 410;

export const googleCalendar: CalendarBackend = {
  describe(e) {
    const err = e as {
      message?: string;
      response?: { data?: { error?: unknown; error_description?: string } };
    };
    const data = err.response?.data;
    if (data?.error === 'invalid_grant') {
      return 'Google Calendar access expired. Connect it again in Settings. If this happens weekly, the Google Cloud app is still in Testing: publish it.';
    }
    return data?.error_description || err.message || String(e);
  },

  api(tokens, save) {
    const auth = oauthClient();
    auth.setCredentials(tokens as Credentials);
    auth.on('tokens', (fresh) => {
      void save(fresh).catch((e) =>
        logger.error('Saving refreshed Google tokens failed:', e)
      );
    });
    const cal = gcal({ version: 'v3', auth });

    return {
      async calendars() {
        const res = await cal.calendarList.list({
          minAccessRole: 'freeBusyReader',
          maxResults: 250,
        });
        return (res.data.items ?? [])
          .filter((c) => c.id)
          .map((c) => ({
            id: c.id!,
            name: c.summaryOverride || c.summary || c.id!,
            primary: !!c.primary,
          }));
      },

      async createCalendar(name, zone) {
        const res = await cal.calendars.insert({
          requestBody: { summary: name, timeZone: zone },
        });
        return res.data.id!;
      },

      // Google reads all-day events in each calendar's own zone.
      async busy(calendarIds, from, to) {
        const res = await cal.freebusy.query({
          requestBody: {
            timeMin: new Date(from).toISOString(),
            timeMax: new Date(to).toISOString(),
            items: calendarIds.map((id) => ({ id })),
          },
        });
        const out: Interval[] = [];
        for (const c of Object.values(res.data.calendars ?? {})) {
          for (const b of c.busy ?? []) {
            if (b.start && b.end) {
              out.push({ start: Date.parse(b.start), end: Date.parse(b.end) });
            }
          }
        }
        return out;
      },

      async insertEvent(calendarId, event) {
        const res = await cal.events.insert({
          calendarId,
          requestBody: googleEvent(event),
        });
        return res.data.id!;
      },

      async updateEvent(calendarId, eventId, event) {
        try {
          await cal.events.patch({
            calendarId,
            eventId,
            requestBody: googleEvent(event),
          });
          return true;
        } catch (e) {
          if (isGone(e)) return false;
          throw e;
        }
      },

      async deleteEvent(calendarId, eventId) {
        try {
          await cal.events.delete({ calendarId, eventId });
        } catch (e) {
          if (!isGone(e)) throw e;
        }
      },
    };
  },
};
