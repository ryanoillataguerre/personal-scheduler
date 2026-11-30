// Turns "which hours I work each day" into concrete time windows.
import { DateTime } from 'luxon';
import type { Window } from '../scheduler/scheduler.js';
import { normName } from '../scheduler/scheduler.js';

/** One stretch of workable time on a day. Times are "HH:MM" in local time. */
export interface HourRange {
  start: string;
  end: string;
  /** What this block of hours is called (e.g. "focus"). Tasks can be limited to named blocks. */
  name?: string | null;
  /** Reserve the block for work that picks its name. Only meaningful on a named block. */
  strict?: boolean;
  /** Minutes of the block to keep free: nothing is planned into them. Left out for none. */
  freeMin?: number;
}

export interface Hours {
  /** Default week. Keys are ISO weekdays: "1" Monday through "7" Sunday. */
  weekly: Record<string, HourRange[]>;
  /** Specific dates ("YYYY-MM-DD") that replace the default. [] is a day off. */
  overrides: Record<string, HourRange[]>;
}

export const DEFAULT_HOURS: Hours = {
  weekly: {
    '1': [{ start: '09:00', end: '17:00', name: null, strict: false }],
    '2': [{ start: '09:00', end: '17:00', name: null, strict: false }],
    '3': [{ start: '09:00', end: '17:00', name: null, strict: false }],
    '4': [{ start: '09:00', end: '17:00', name: null, strict: false }],
    '5': [{ start: '09:00', end: '17:00', name: null, strict: false }],
    '6': [],
    '7': [],
  },
  overrides: {},
};

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));

/**
 * Which end of a block its free time is kept at: the start of a block that
 * sits mostly in the morning (its middle is before noon), so the day begins
 * gently, and the end of any later block, so the day winds down.
 */
export const freeAt = (r: Pick<HourRange, 'start' | 'end'>): 'start' | 'end' =>
  minutes(r.start) + minutes(r.end) < 2 * 12 * 60 ? 'start' : 'end';

/** The free time to keep on a range: a whole number of minutes, no more than the range has. */
function parseFree(raw: unknown, start: string, end: string): number {
  const free = raw == null || raw === '' ? 0 : Number(raw);
  if (!Number.isInteger(free) || free < 0)
    throw new Error('Free time must be a whole number of minutes');
  return Math.min(free, minutes(end) - minutes(start));
}

function parseRange(r: unknown): HourRange {
  const o = (r ?? {}) as Record<string, unknown>;
  const start = String(o.start ?? '');
  let end = String(o.end ?? '');
  if (end === '24:00') end = '23:59';
  if (!HHMM.test(start) || !HHMM.test(end))
    throw new Error(`Times must be HH:MM, got "${start}"–"${end}"`);
  if (end <= start)
    throw new Error(`A time range must end after it starts (${start}–${end})`);
  // "location" is what this field was called before blocks had names.
  const name = normName((o.name ?? o.location) as string | null);
  const freeMin = parseFree(o.freeMin, start, end);
  return {
    start,
    end,
    name,
    strict: name !== null && o.strict === true,
    ...(freeMin > 0 && { freeMin }),
  };
}

/** Read hours saved by an earlier version, where a block's name was its "location". */
export function upgradeHours(stored: Hours): Hours {
  const fix = (list: (HourRange & { location?: string | null })[]) =>
    list.map((r) => {
      const name = normName(r.name ?? r.location);
      return {
        start: r.start,
        end: r.end,
        name,
        strict: name !== null && r.strict === true,
        ...(r.freeMin ? { freeMin: r.freeMin } : {}),
      };
    });
  const map = (days: Record<string, HourRange[]>) =>
    Object.fromEntries(
      Object.entries(days ?? {}).map(([k, list]) => [k, fix(list ?? [])])
    );
  return { weekly: map(stored.weekly), overrides: map(stored.overrides) };
}

/** Validate and normalize hours coming from the client. Throws on bad input. */
export function parseHours(raw: unknown): Hours {
  const o = (raw ?? {}) as Record<string, unknown>;
  const weeklyIn = (o.weekly ?? {}) as Record<string, unknown>;
  const overridesIn = (o.overrides ?? {}) as Record<string, unknown>;
  const weekly: Record<string, HourRange[]> = {};
  for (let d = 1; d <= 7; d++) {
    const list = weeklyIn[String(d)];
    weekly[String(d)] = Array.isArray(list) ? list.map(parseRange) : [];
  }
  const overrides: Record<string, HourRange[]> = {};
  for (const [date, list] of Object.entries(overridesIn)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date))
      throw new Error(`Dates must be YYYY-MM-DD, got "${date}"`);
    overrides[date] = Array.isArray(list) ? list.map(parseRange) : [];
  }
  return { weekly, overrides };
}

/** Drop overrides for dates that have passed so the list does not grow forever. */
export function pruneOverrides(hours: Hours, now: number, zone: string): Hours {
  const today = DateTime.fromMillis(now, { zone }).toISODate()!;
  const overrides: Record<string, HourRange[]> = {};
  for (const [date, list] of Object.entries(hours.overrides))
    if (date >= today) overrides[date] = list;
  return { weekly: hours.weekly, overrides };
}

/** Expand hours into concrete windows for `days` days starting today. */
export function expandWindows(
  hours: Hours,
  now: number,
  zone: string,
  days: number
): Window[] {
  const out: Window[] = [];
  const today = DateTime.fromMillis(now, { zone }).startOf('day');
  for (let i = 0; i < days; i++) {
    const day = today.plus({ days: i });
    const date = day.toISODate()!;
    const ranges =
      hours.overrides[date] ?? hours.weekly[String(day.weekday)] ?? [];
    for (const r of ranges) {
      const [sh, sm] = r.start.split(':').map(Number);
      const [eh, em] = r.end.split(':').map(Number);
      // Building from the calendar date keeps this correct across DST changes.
      const start = day.set({ hour: sh, minute: sm }).toMillis();
      const end = day.set({ hour: eh, minute: em }).toMillis();
      if (end > start)
        out.push({
          start,
          end,
          name: normName(r.name),
          strict: r.strict === true,
          day: date,
          ...(r.freeMin ? { freeMin: r.freeMin, freeAt: freeAt(r) } : {}),
        });
    }
  }
  return out;
}
