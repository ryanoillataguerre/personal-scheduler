import { describe, expect, it } from 'vitest';
import {
  cleanTag,
  clockText,
  clockTime,
  dayKey,
  dayName,
  daysText,
  dur,
  fullDate,
  hhmm,
  horizonKey,
  hourLabel,
  longDay,
  plural,
  shortDate,
  timeOptions,
  toMinutes,
  weekColor,
  weekdayOf,
  weekLayout,
  weekY,
  when,
} from '@/lib/format';
import type { Hours } from '@/types/api';

const LA = 'America/Los_Angeles';
const EN = 'en-US';
// Monday 2026-12-07, 08:00 in Los Angeles.
const NOW = Date.parse('2026-12-07T16:00:00Z');
const HOUR = 3_600_000;

describe('lengths', () => {
  it('writes minutes as hours and minutes', () => {
    expect(dur(45)).toBe('45 min');
    expect(dur(60)).toBe('1 h');
    expect(dur(90)).toBe('1 h 30 min');
    expect(dur(0)).toBe('0 min');
    expect(dur(89.6)).toBe('1 h 30 min'); // rounded to the minute
  });

  it('pluralizes', () => {
    expect(plural(1, 'day')).toBe('1 day');
    expect(plural(3, 'day')).toBe('3 days');
  });
});

describe('days', () => {
  it('gives the calendar date in the time zone, not in UTC', () => {
    expect(dayKey(NOW, LA)).toBe('2026-12-07');
    // 23:30 on the 7th in Los Angeles is already the 8th in UTC.
    expect(dayKey(Date.parse('2026-12-08T07:30:00Z'), LA)).toBe('2026-12-07');
    expect(dayKey(Date.parse('2026-12-08T07:30:00Z'), 'UTC')).toBe('2026-12-08');
  });

  it('names today and tomorrow, and other days by weekday', () => {
    expect(dayName(NOW + 2 * HOUR, NOW, LA, EN)).toEqual(['Today', 'Dec 7']);
    expect(dayName(NOW + 24 * HOUR, NOW, LA, EN)).toEqual(['Tomorrow', 'Dec 8']);
    expect(dayName(NOW + 48 * HOUR, NOW, LA, EN)).toEqual(['Wednesday', 'Dec 9']);
    expect(dayName(NOW - 24 * HOUR, NOW, LA, EN)).toEqual(['Sunday', 'Dec 6']);
  });

  it('writes an instant as a day and a time', () => {
    expect(clockTime(NOW + HOUR, LA, EN)).toBe('9:00 AM');
    expect(when(NOW + HOUR, NOW, LA, EN)).toBe('Today 9:00 AM');
    expect(when(NOW + 30.5 * HOUR, NOW, LA, EN)).toBe('Tomorrow 2:30 PM');
    // The weekday alone, while it can only mean the coming one.
    expect(when(NOW + 6 * 24 * HOUR, NOW, LA, EN)).toBe('Sunday 8:00 AM');
    // From a week out, and for the past, the date goes with it.
    expect(when(NOW + 7 * 24 * HOUR, NOW, LA, EN)).toBe('Monday, Dec 14 8:00 AM');
    expect(when(NOW + 11 * 24 * HOUR, NOW, LA, EN)).toBe('Friday, Dec 18 8:00 AM');
    expect(when(NOW - 3 * 24 * HOUR, NOW, LA, EN)).toBe('Friday, Dec 4 8:00 AM');
    expect(longDay(NOW, LA, EN)).toBe('Monday, December 7');
  });

  it('formats a calendar date without shifting it by the reader zone', () => {
    expect(shortDate('2026-12-11', EN)).toBe('Fri, Dec 11');
    expect(fullDate('2026-12-25', EN)).toBe('Friday, Dec 25');
    expect(weekdayOf('2026-12-07')).toBe(1);
    expect(weekdayOf('2026-12-13')).toBe(7); // Sunday is 7, not 0
  });

  it('finds the last day the plan reaches', () => {
    expect(horizonKey(NOW, 14, LA)).toBe('2026-12-20');
    expect(horizonKey(NOW, 1, LA)).toBe('2026-12-07');
  });

  it('writes lists of weekdays in words', () => {
    expect(daysText([1, 2, 3, 4, 5])).toBe('weekdays');
    expect(daysText([6, 7])).toBe('weekends');
    expect(daysText([1, 3, 5])).toBe('Mon, Wed, Fri');
    expect(daysText([])).toBe('');
  });
});

describe('times of day', () => {
  it('converts between minutes and HH:MM', () => {
    expect(hhmm(0)).toBe('00:00');
    expect(hhmm(435)).toBe('07:15');
    expect(hhmm(1439)).toBe('23:59');
    expect(toMinutes('07:15')).toBe(435);
    expect(toMinutes(hhmm(1020))).toBe(1020);
  });

  it('shows a time as the reader clock would', () => {
    expect(clockText('17:15', EN)).toBe('5:15 PM');
    expect(clockText('00:00', EN)).toBe('12:00 AM');
    expect(clockText('17:15', 'en-GB')).toBe('17:15');
    expect(hourLabel(9, EN)).toBe('9 AM');
    expect(hourLabel(24, EN)).toBe('12 AM');
  });

  it('offers a start time every 15 minutes from midnight', () => {
    const options = timeOptions('09:00', {}, EN);
    expect(options).toHaveLength(96);
    expect(options[0]).toEqual({ value: '00:00', label: '12:00 AM' });
    expect(options[1].value).toBe('00:15');
    expect(options.at(-1)).toEqual({ value: '23:45', label: '11:45 PM' });
  });

  it('offers an end time that cannot be the start of the day and can be midnight', () => {
    const options = timeOptions('17:00', { end: true }, EN);
    expect(options[0].value).toBe('00:15');
    expect(options.at(-1)).toEqual({ value: '23:59', label: 'Midnight' });
    expect(options).toHaveLength(96);
  });

  it('puts a "none" choice first when asked, so the time can be cleared', () => {
    const options = timeOptions(null, { none: 'No set time' }, EN);
    expect(options[0]).toEqual({ value: '', label: 'No set time' });
    expect(options).toHaveLength(97);
  });

  it('keeps a saved time that is off the 15-minute grid, in order', () => {
    const values = timeOptions('07:20', {}, EN).map((o) => o.value);
    expect(values).toHaveLength(97);
    expect(values.slice(28, 31)).toEqual(['07:00', '07:15', '07:20']);
  });
});

describe('tags', () => {
  it('cleans a tag the way the server does', () => {
    expect(cleanTag('#Job   Hunt ')).toBe('job hunt');
    expect(cleanTag('a,b')).toBe('a b');
    expect(cleanTag('x'.repeat(40))).toHaveLength(30);
    expect(cleanTag(' , ')).toBe('');
  });
});

describe('the week chart', () => {
  const day = [
    { start: '09:00', end: '12:00', name: null, strict: false },
    { start: '13:00', end: '17:00', name: 'focus', strict: false },
  ];
  const hours: Hours = {
    weekly: {
      '1': day,
      '2': day,
      '3': day,
      '4': [{ start: '17:00', end: '18:00', name: 'review', strict: true }],
      '5': [],
      '6': [],
      '7': [],
    },
    // Wednesday the 9th is a one-off day off; next week's change is not this week's business.
    overrides: { '2026-12-09': [], '2026-12-15': [{ start: '06:00', end: '07:00' }] },
  };

  it('lays out Monday to Sunday of the current week, with one-off days applied', () => {
    const w = weekLayout(hours, NOW, LA)!;
    expect(w.days.map((d) => `${d.letter} ${d.dom}`)).toEqual([
      'Mon 7',
      'Tue 8',
      'Wed 9',
      'Thu 10',
      'Fri 11',
      'Sat 12',
      'Sun 13',
    ]);
    expect(w.days.map((d) => d.today)).toEqual([true, false, false, false, false, false, false]);
    expect(w.days[2]).toMatchObject({ date: '2026-12-09', oneOff: true, ranges: [] });
    expect(w.days[0].ranges.map((r) => [r.a, r.b])).toEqual([
      [540, 720],
      [780, 1020],
    ]);
  });

  it('starts the week on Monday even when today is Sunday', () => {
    const sunday = Date.parse('2026-12-13T20:00:00Z'); // noon on Sunday the 13th in LA
    const w = weekLayout(hours, sunday, LA)!;
    expect(w.days[0].date).toBe('2026-12-07');
    expect(w.days[6]).toMatchObject({ date: '2026-12-13', today: true });
  });

  it('fits the time axis to the hours in use and draws the hour lines', () => {
    const w = weekLayout(hours, NOW, LA)!;
    expect([w.lo, w.hi]).toEqual([9, 18]);
    expect(w.perHour).toBe(33); // 300px shared out over 9 hours
    expect(w.height).toBe(297);
    expect(w.lines).toHaveLength(10);
    expect(w.lines[0]).toEqual({ top: 0, minor: false, hour: 9 });
    expect(w.lines[1]).toEqual({ top: 33, minor: false, hour: 10 });
    expect(weekY(w, 9 * 60)).toBe(0);
    expect(weekY(w, 13 * 60 + 30)).toBe(148.5);
  });

  it('widens a short day to six hours, and labels every other line when it is tall', () => {
    const short: Hours = {
      weekly: { '1': [{ start: '22:00', end: '23:59' }] },
      overrides: {},
    };
    const w = weekLayout(short, NOW, LA)!;
    expect([w.lo, w.hi]).toEqual([18, 24]); // cannot grow past midnight, so it grows earlier
    const long: Hours = {
      weekly: { '1': [{ start: '06:00', end: '22:00' }] },
      overrides: {},
    };
    const tall = weekLayout(long, NOW, LA)!;
    expect(tall.perHour).toBe(20);
    expect(tall.lines.map((l) => l.hour).slice(0, 4)).toEqual([6, null, 8, null]);
  });

  it('marks now on the axis only while it is in view', () => {
    // 08:00 is before the 09:00 the axis starts at.
    expect(weekLayout(hours, NOW, LA)!.nowTop).toBeNull();
    // 10:30: an hour and a half down the axis.
    expect(weekLayout(hours, NOW + 2.5 * HOUR, LA)!.nowTop).toBe(49.5);
  });

  it('totals the hours and builds the legend, named blocks first', () => {
    const w = weekLayout(hours, NOW, LA)!;
    expect(w.names).toEqual(['focus', 'review']);
    expect(w.totalMin).toBe(2 * 420 + 60); // Mon and Tue in full, Thu's review hour; Wed is off
    expect(w.legend).toEqual([
      { name: 'focus', minutes: 480, strict: false },
      { name: 'review', minutes: 60, strict: true },
      { name: null, minutes: 360, strict: false },
    ]);
    expect(weekColor(w.names, 'review')).toBe('c1');
    expect(weekColor(w.names, null)).toBe('plain');
    expect(w.summary).toBe(
      "This week's hours: 15 h in total. Mon 09:00 to 12:00, 13:00 to 17:00 focus; Tue 09:00 to 12:00, 13:00 to 17:00 focus; Thu 17:00 to 18:00 review"
    );
  });

  it('has nothing to draw when the week has no hours', () => {
    expect(weekLayout({ weekly: {}, overrides: {} }, NOW, LA)).toBeNull();
    // A range the wrong way round, as can happen mid-edit, is left out.
    const backwards: Hours = {
      weekly: { '1': [{ start: '12:00', end: '09:00' }] },
      overrides: {},
    };
    expect(weekLayout(backwards, NOW, LA)).toBeNull();
  });
});
