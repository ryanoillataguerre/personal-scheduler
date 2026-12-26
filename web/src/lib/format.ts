// Formatting helpers. All pure: the time zone and the current time are passed
// in, never read from a global, which is what lets them be tested.
//
// Functions that produce text for the reader take an optional `locale`. In the
// app it is left out, so the browser's own language and clock style are used.
import type { HourRange, Hours } from '@/types/api';

export const DAYS = [
  '',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];
export const DAY_SHORT = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const PRIORITY: Record<number, string> = {
  1: 'Critical',
  2: 'High',
  3: 'Normal',
  4: 'Low',
};

const DAY_MS = 86_400_000;

// Making a formatter takes far longer than using one, and drawing the week
// formats thousands of times. Each kind is made once and kept.
const formats = new Map<string, Intl.DateTimeFormat>();
function dateFormat(
  locale: string | undefined,
  options: Intl.DateTimeFormatOptions
): Intl.DateTimeFormat {
  const key = `${locale ?? ''} ${JSON.stringify(options)}`;
  let format = formats.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, options);
    formats.set(key, format);
  }
  return format;
}

// ---- Lengths and counts ------------------------------------------------------

/** A length in minutes, in words: 45 min, 2 h, 1 h 30 min. */
export function dur(min: number): string {
  min = Math.round(min);
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

export const plural = (n: number, word: string) =>
  `${n} ${word}${n === 1 ? '' : 's'}`;

// ---- Days ----------------------------------------------------------------------

/** The calendar date ("YYYY-MM-DD") an instant falls on in a time zone. */
export const dayKey = (ms: number, zone: string): string =>
  dateFormat('en-CA', { timeZone: zone }).format(ms);

/** The time of day of an instant, as the reader's clock shows it. */
export const clockTime = (ms: number, zone: string, locale?: string): string =>
  dateFormat(locale, {
    timeZone: zone,
    hour: 'numeric',
    minute: '2-digit',
  }).format(ms);

/** How to call the day of an instant ("Today", "Tomorrow" or the weekday), and its date. */
export function dayName(
  ms: number,
  now: number,
  zone: string,
  locale?: string
): [string, string] {
  const key = dayKey(ms, zone);
  const date = dateFormat(locale, {
    timeZone: zone,
    month: 'short',
    day: 'numeric',
  }).format(ms);
  if (key === dayKey(now, zone)) return ['Today', date];
  if (key === dayKey(now + DAY_MS, zone)) return ['Tomorrow', date];
  const weekday = dateFormat(locale, {
    timeZone: zone,
    weekday: 'long',
  }).format(ms);
  return [weekday, date];
}

// A "YYYY-MM-DD" date has no time zone. Formatting it at noon UTC keeps it on
// the same day whatever zone the reader is in.
const noonUtc = (key: string) => new Date(`${key}T12:00:00Z`);

/** "Today 9:00 AM", "Thursday 2:30 PM", and "Friday, Dec 18 2:00 PM" a week or more out. */
export const when = (
  ms: number,
  now: number,
  zone: string,
  locale?: string
): string => {
  const [name, date] = dayName(ms, now, zone, locale);
  // A weekday on its own means the nearest one. Past that, or in the past,
  // "Friday" could be any Friday, so the date goes with it.
  const days = Math.round(
    (noonUtc(dayKey(ms, zone)).getTime() - noonUtc(dayKey(now, zone)).getTime()) /
      DAY_MS
  );
  const day = days < 0 || days > 6 ? `${name}, ${date}` : name;
  return `${day} ${clockTime(ms, zone, locale)}`;
};

/** The heading of the main screen: "Monday, December 7". */
export const longDay = (ms: number, zone: string, locale?: string): string =>
  dateFormat(locale, {
    timeZone: zone,
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  }).format(ms);

/** A calendar date in short: "Fri, Dec 11". */
export const shortDate = (key: string, locale?: string): string =>
  dateFormat(locale, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(noonUtc(key));

/** A calendar date with its weekday in full: "Friday, Dec 25". */
export const fullDate = (key: string, locale?: string): string =>
  dateFormat(locale, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(noonUtc(key));

/** ISO weekday (1 Monday to 7 Sunday) of a calendar date. */
export const weekdayOf = (key: string): number =>
  noonUtc(key).getUTCDay() || 7;

/** Last date the plan reaches. */
export const horizonKey = (
  now: number,
  horizonDays: number,
  zone: string
): string => dayKey(now + (horizonDays - 1) * DAY_MS, zone);

/** A list of ISO weekdays in words: "weekdays", "weekends" or "Mon, Wed, Fri". */
export function daysText(days: number[]): string {
  const key = days.join('');
  if (key === '12345') return 'weekdays';
  if (key === '67') return 'weekends';
  return days.map((d) => DAY_SHORT[d]).join(', ');
}

// ---- Times of day ----------------------------------------------------------------

/** Minutes since midnight as "HH:MM". */
export const hhmm = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** "HH:MM" as minutes since midnight. */
export const toMinutes = (t: string): number =>
  Number(t.slice(0, 2)) * 60 + Number(t.slice(3));

/** Minutes since midnight of an instant, on the clock of a time zone. */
export const minuteOfDay = (ms: number, zone: string): number =>
  toMinutes(
    dateFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZone: zone,
    }).format(ms)
  );

/** "17:15" as the reader's clock would show it. */
export const clockText = (time: string, locale?: string): string =>
  dateFormat(locale, {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC',
  }).format(new Date(`2000-01-01T${time}:00Z`));

/** An hour of the day as an axis label: "9 AM". */
export const hourLabel = (hour: number, locale?: string): string =>
  dateFormat(locale, { hour: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(2000, 0, 1, hour % 24))
  );

export interface TimeOption {
  value: string;
  label: string;
}

/**
 * Choices for a time-of-day menu, every 15 minutes. `none` adds an empty
 * first choice with that label; `end` makes it an end time, which cannot be
 * the start of the day and can be midnight.
 *
 * Times are menus and not native time fields because phone browsers give no
 * dependable way to empty a native time field once it has a value.
 */
export function timeOptions(
  value: string | null | undefined,
  { none = null, end = false }: { none?: string | null; end?: boolean } = {},
  locale?: string
): TimeOption[] {
  const list: string[] = [];
  for (let m = end ? 15 : 0; m < 1440; m += 15) list.push(hhmm(m));
  if (end) list.push('23:59');
  if (value && !list.includes(value)) list.push(value); // keep a time that is off the 15-minute grid
  list.sort();
  const label = (v: string) =>
    v === '23:59' ? 'Midnight' : clockText(v, locale);
  return [
    ...(none === null ? [] : [{ value: '', label: none }]),
    ...list.map((v) => ({ value: v, label: label(v) })),
  ];
}

// ---- Tags ----------------------------------------------------------------------

/** A tag as the server will store it: no commas or leading #, lower case, 30 characters at most. */
export const cleanTag = (raw: string): string =>
  String(raw)
    .replace(/,/g, ' ')
    .replace(/^#+/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .slice(0, 30)
    .trim();

// ---- The week chart ----------------------------------------------------------------

/** A range of hours with its start and end in minutes since midnight. */
export interface WeekRange extends HourRange {
  a: number;
  b: number;
}

export interface WeekDay {
  /** "YYYY-MM-DD". */
  date: string;
  /** The date has one-off hours in place of its usual ones. */
  oneOff: boolean;
  ranges: WeekRange[];
  /** Day of the month. */
  dom: number;
  /** "Mon", "Tue", ... */
  letter: string;
  today: boolean;
}

export interface WeekLayout {
  /** Monday to Sunday of the current week. */
  days: WeekDay[];
  /** The first and last whole hour on the time axis. */
  lo: number;
  hi: number;
  /** Pixels per hour, and the height of the axis. */
  perHour: number;
  height: number;
  /** One line per hour. Minor lines carry no label. */
  lines: { top: number; minor: boolean; hour: number | null }[];
  /** Where the "now" line goes, in pixels from the top. Null when now is off the axis. */
  nowTop: number | null;
  /** Block names in use this week, sorted. Their order decides their color. */
  names: string[];
  totalMin: number;
  legend: { name: string | null; minutes: number; strict: boolean }[];
  /** Read out by screen readers in place of the picture. */
  summary: string;
}

const minutesOf = (t: string | undefined): number =>
  /^\d\d:\d\d$/.test(t ?? '') ? toMinutes(t!) : NaN;

/**
 * The hours of a calendar date ("YYYY-MM-DD"): its one-off hours if it has
 * them, else those of its kind of day, else its weekday's. A range that does not run forward is left out.
 */
export const rangesOn = (hours: Hours, date: string): WeekRange[] =>
  (
    (date in hours.overrides
      ? hours.overrides[date]
      : (hours.types?.find((t) => t.id === hours.days?.[date])?.ranges ??
        hours.weekly[String(weekdayOf(date))])) ?? []
  )
    .map((r) => ({ ...r, a: minutesOf(r.start), b: minutesOf(r.end) }))
    .filter((r) => r.b > r.a);

/** Pixels from the top of the axis for a time in minutes since midnight. */
export const weekY = (layout: Pick<WeekLayout, 'lo' | 'perHour'>, m: number) =>
  ((m - layout.lo * 60) / 60) * layout.perHour;

/** The color class of a block name: one of six in turn, or "plain" for no name. */
export const weekColor = (names: string[], name: string | null | undefined) =>
  name ? `c${names.indexOf(name) % 6}` : 'plain';

/**
 * Where everything goes in the picture of this week's hours: one column per
 * day, blocks placed by time of day. Returns null when the week has no hours.
 */
export function weekLayout(
  hours: Hours,
  now: number,
  zone: string
): WeekLayout | null {
  // Work in UTC-noon dates so stepping through the week is safe across clock changes.
  const todayKey = dayKey(now, zone);
  const today = noonUtc(todayKey);
  const monday = new Date(
    today.getTime() - ((today.getUTCDay() + 6) % 7) * DAY_MS
  );
  const days: WeekDay[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(monday.getTime() + i * DAY_MS);
    const date = d.toISOString().slice(0, 10);
    days.push({
      date,
      oneOff: date in hours.overrides || date in (hours.days ?? {}),
      ranges: rangesOn(hours, date),
      dom: d.getUTCDate(),
      letter: DAY_SHORT[i + 1],
      today: date === todayKey,
    });
  }
  const all = days.flatMap((d) => d.ranges);
  if (!all.length) return null;

  // Fit the time axis to the hours in use, on whole hours.
  let lo = Math.floor(Math.min(...all.map((r) => r.a)) / 60);
  let hi = Math.ceil(Math.max(...all.map((r) => r.b)) / 60);
  while (hi - lo < 6) {
    if (hi < 24) hi++;
    else lo--;
  }
  const perHour = Math.max(20, Math.min(36, Math.round(300 / (hi - lo))));
  const height = (hi - lo) * perHour;
  const step = perHour >= 26 ? 1 : 2;
  const lines = [];
  for (let hr = lo; hr <= hi; hr++) {
    const minor = (hr - lo) % step !== 0;
    lines.push({ top: (hr - lo) * perHour, minor, hour: minor ? null : hr });
  }

  const nowMin = minuteOfDay(now, zone);
  const nowTop =
    nowMin >= lo * 60 && nowMin <= hi * 60
      ? weekY({ lo, perHour }, nowMin)
      : null;

  const names = [
    ...new Set(all.map((r) => r.name).filter((n): n is string => !!n)),
  ].sort();
  const total = (list: WeekRange[]) =>
    list.reduce((sum, r) => sum + (r.b - r.a), 0);
  const legend = [...names, null]
    .map((name) => {
      const list = all.filter((r) => (r.name ?? null) === name);
      return {
        name,
        minutes: total(list),
        strict: list.some((r) => r.strict),
        count: list.length,
      };
    })
    .filter((entry) => entry.count > 0)
    .map(({ name, minutes, strict }) => ({ name, minutes, strict }));

  const summary =
    `This week's hours: ${dur(total(all))} in total. ` +
    days
      .filter((d) => d.ranges.length)
      .map(
        (d) =>
          `${d.letter} ${d.ranges.map((r) => `${r.start} to ${r.end}${r.name ? ` ${r.name}` : ''}`).join(', ')}`
      )
      .join('; ');

  return {
    days,
    lo,
    hi,
    perHour,
    height,
    lines,
    nowTop,
    names,
    totalMin: total(all),
    legend,
    summary,
  };
}
