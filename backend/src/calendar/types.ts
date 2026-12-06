import type { Tokens } from '../auth/oauth.js';
import type { Interval } from '../scheduler/scheduler.js';

/** One of the user's calendars, to choose busy time from. */
export interface CalendarInfo {
  id: string;
  name: string;
  /** The account's main calendar. Settings stores it as "primary". */
  primary: boolean;
}

/** A block as it is written to a calendar, whichever one. */
export interface CalendarEvent {
  blockId: string;
  taskId: string;
  title: string;
  description: string;
  start: Date;
  end: Date;
  /** Minutes before the start to alert. Null for no alert, as for a done block. */
  reminderMin: number | null;
}

/** What Dayloop asks of one user's calendar, at Google or at Microsoft. */
export interface CalendarApi {
  /** Every calendar the user has, the one Dayloop made among them. */
  calendars(): Promise<CalendarInfo[]>;
  /** Make the calendar Dayloop writes its blocks to. Returns its id. */
  createCalendar(name: string, zone: string): Promise<string>;
  /**
   * Busy time on these calendars, "primary" being the main one. `zone` is
   * the user's: an all-day event is busy for that day where they are.
   */
  busy(
    calendarIds: string[],
    from: number,
    to: number,
    zone: string
  ): Promise<Interval[]>;
  /** Returns the new event's id. */
  insertEvent(calendarId: string, event: CalendarEvent): Promise<string>;
  /** False when the event is no longer there, deleted by hand. */
  updateEvent(
    calendarId: string,
    eventId: string,
    event: CalendarEvent
  ): Promise<boolean>;
  /** An event that is already gone is fine. */
  deleteEvent(calendarId: string, eventId: string): Promise<void>;
}

/** One provider's calendar. CalendarService picks one for each user. */
export interface CalendarBackend {
  /**
   * A client for one user, from their stored tokens. `save` keeps tokens it
   * refreshes along the way.
   */
  api(tokens: Tokens, save: (tokens: Tokens) => Promise<void>): CalendarApi;
  /** What went wrong, in words to show in the app. */
  describe(error: unknown): string;
}
