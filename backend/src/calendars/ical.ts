// Reading iCalendar text, which is what CalDAV servers such as iCloud keep:
// one object for each event, with its repeats as a rule and the changed ones
// beside it.
import ICAL from 'ical.js';
import { DateTime, IANAZone } from 'luxon';
import type { RemoteEvent } from './types.js';

/** Far more repeats than anyone has lived through. Stops a rule gone wrong. */
const MAX_REPEATS = 50_000;

/**
 * An iCalendar time as an instant. Times in a named zone go through the
 * system's zone data. Zones only the file knows, as Outlook makes them, use
 * the file's own definition. A time with no zone is on the user's clock.
 */
function instant(t: ICAL.Time, tzid: string | null, zone: string): number {
  const own = t.zone;
  if (!t.isDate) {
    if (own === ICAL.Timezone.utcTimezone) return t.toJSDate().getTime();
    if (tzid && !IANAZone.isValidZone(tzid)) {
      if (own && own !== ICAL.Timezone.localTimezone) {
        return t.toJSDate().getTime();
      }
      tzid = null;
    }
  }
  return DateTime.fromObject(
    {
      year: t.year,
      month: t.month,
      day: t.day,
      hour: t.isDate ? 0 : t.hour,
      minute: t.isDate ? 0 : t.minute,
      second: t.isDate ? 0 : t.second,
    },
    { zone: (!t.isDate && tzid) || zone }
  ).toMillis();
}

const tzidOf = (c: ICAL.Component, name: string): string | null => {
  const id = c.getFirstProperty(name)?.getFirstParameter('tzid');
  return id ? id.replace(/^\//, '') : null;
};

/** What one event object says is on between two times. */
export function eventsIn(
  text: string,
  from: number,
  to: number,
  zone: string,
  /** The person's own addresses, to tell what they declined. */
  mine: string[] = []
): RemoteEvent[] {
  const root = new ICAL.Component(ICAL.parse(text));
  const parts = root.getAllSubcomponents('vevent');
  const master = parts.find((c) => !c.hasProperty('recurrence-id'));
  const changed = parts.filter((c) => c.hasProperty('recurrence-id'));
  const out: RemoteEvent[] = [];

  const skip = (c: ICAL.Component): boolean => {
    if (String(c.getFirstPropertyValue('status')).toUpperCase() === 'CANCELLED')
      return true;
    return c.getAllProperties('attendee').some((a) => {
      const who = String(a.getFirstValue())
        .replace(/^mailto:/i, '')
        .toLowerCase();
      return (
        mine.includes(who) &&
        String(a.getFirstParameter('partstat')).toUpperCase() === 'DECLINED'
      );
    });
  };

  /** Add one occurrence, starting at `start`, if it is in range. */
  const add = (c: ICAL.Component, start: ICAL.Time) => {
    const event = new ICAL.Event(c, { strictExceptions: true });
    const end = start.clone();
    end.addDuration(event.duration);
    const tz = tzidOf(c, 'dtstart');
    const a = instant(start, tz, zone);
    let b = instant(end, tz, zone);
    // The end may be written in another zone, as for a flight.
    const endTz = tzidOf(c, 'dtend');
    if (endTz && endTz !== tz) {
      const first = instant(event.startDate, tz, zone);
      b = a + (instant(event.endDate, endTz, zone) - first);
    }
    if (b < a || b <= from || a >= to || (a === b && a < from)) return;
    out.push({
      uid: event.uid || '',
      title: String(event.summary ?? '').trim() || 'Untitled',
      start: a,
      end: b,
      allDay: start.isDate,
      busy:
        String(c.getFirstPropertyValue('transp')).toUpperCase() !==
        'TRANSPARENT',
    });
  };

  if (master && !skip(master)) {
    const event = new ICAL.Event(master, { strictExceptions: true });
    if (!event.isRecurring()) {
      add(master, event.startDate);
    } else {
      const tz = tzidOf(master, 'dtstart');
      // Changed occurrences are added below, from what replaced them.
      const replaced = new Set(
        changed.map((c) =>
          instant(
            c.getFirstPropertyValue('recurrence-id') as ICAL.Time,
            tzidOf(c, 'recurrence-id') ?? tz,
            zone
          )
        )
      );
      const repeats = event.iterator();
      for (let i = 0; i < MAX_REPEATS; i++) {
        const next = repeats.next();
        if (!next) break;
        const at = instant(next, tz, zone);
        if (at >= to) break;
        if (!replaced.has(at)) add(master, next);
      }
    }
  }
  for (const c of changed) {
    if (!skip(c))
      add(c, c.getFirstPropertyValue('dtstart') as unknown as ICAL.Time);
  }
  return out;
}
