import type { Calendar, CalendarAccount, CalendarEvent } from '@prisma/client';

/** A calendar as its provider describes it. */
export interface RemoteCalendar {
  externalId: string;
  name: string;
  color: string | null;
  /** One nobody plans around, such as public holidays. Starts as shown only. */
  background: boolean;
}

/** One time an event happens, as its provider describes it. */
export interface RemoteEvent {
  uid: string;
  title: string;
  /** Epoch milliseconds. */
  start: number;
  end: number;
  allDay: boolean;
  busy: boolean;
}

/** Reads one calendar account. There is one kind for each provider. */
export interface CalendarReader {
  calendars(): Promise<RemoteCalendar[]>;
  /**
   * What is on a calendar between two times, repeats written out. Leaves out
   * what was cancelled or declined. `zone` is where an all-day event's day
   * begins and ends.
   */
  events(
    calendarId: string,
    from: number,
    to: number,
    zone: string
  ): Promise<RemoteEvent[]>;
}

export type Use = 'blocks' | 'shown' | 'off';

export interface CalendarDto {
  id: string;
  name: string;
  color: string | null;
  use: Use;
}

/** A connected account. Never carries its sign-in. */
export interface CalendarAccountDto {
  id: string;
  provider: 'google' | 'icloud';
  address: string;
  error: string | null;
  /** When it was last read in full, epoch milliseconds. */
  readAt: number | null;
  calendars: CalendarDto[];
}

/** An event on one of the calendars, as the app draws it. */
export interface EventDto {
  id: string;
  calendarId: string;
  title: string;
  start: number;
  end: number;
  allDay: boolean;
  /** Nothing is planned over it. */
  blocks: boolean;
}

export const toAccountDto = (
  a: CalendarAccount & { calendars: Calendar[] }
): CalendarAccountDto => ({
  id: a.id,
  provider: a.provider === 'Google' ? 'google' : 'icloud',
  address: a.address,
  error: a.error,
  readAt: a.readAt?.getTime() ?? null,
  calendars: a.calendars.map((c) => ({
    id: c.id,
    name: c.name,
    color: c.color,
    use: c.use.toLowerCase() as Use,
  })),
});

export const toEventDto = (
  e: CalendarEvent & { calendar: Pick<Calendar, 'use'> }
): EventDto => ({
  id: e.id,
  calendarId: e.calendarId,
  title: e.title,
  start: e.start.getTime(),
  end: e.end.getTime(),
  allDay: e.allDay,
  blocks: e.busy && e.calendar.use === 'Blocks',
});
