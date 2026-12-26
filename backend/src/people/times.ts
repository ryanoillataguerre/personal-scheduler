// The arithmetic behind keeping up with people: who is due, and which stretch
// of a day could be kept for them. No database and no clock here.
import { DateTime } from 'luxon';
import { type Hours, rangesOn } from '../hours/hours.js';
import type { Interval } from '../scheduler/scheduler.js';

const MIN = 60_000;
const DAY = 86_400_000;
/** Nothing is suggested that would end later than this, in minutes past midnight. */
const LATEST = 22 * 60 + 30;
/** How long after work ends time for someone can begin. */
const AFTER_WORK = 30;
/** Starts to try, in this order: after work, or on a day without any. */
const EVENING = 18 * 60;
const FREE_DAY = [14 * 60, 18 * 60, 10 * 60];

/** The Monday-to-Sunday week a moment falls in. */
export function weekOf(ms: number, zone: string): Interval {
  const start = DateTime.fromMillis(ms, { zone }).startOf('week');
  return { start: start.toMillis(), end: start.plus({ weeks: 1 }).toMillis() };
}

/** Whether a title mentions a name, as a whole word and in any case. */
export function mentions(title: string, name: string): boolean {
  const words = (s: string) =>
    ` ${s
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()} `;
  return name.trim() !== '' && words(title).includes(words(name));
}

export interface Rhythm {
  /** Times in each week. More than one only when `weeks` is 1. */
  times: number;
  weeks: number;
  createdAt: number;
}

export interface Standing {
  /** When you last saw or spoke to them. Null for not since they were added. */
  lastAt: number | null;
  nextAt: number | null;
  /** Times still to find room for, in this week and in the one after. */
  missing: [number, number];
  /** For someone every few weeks: when the next time is due. */
  dueAt: number | null;
  /** Past due with nothing planned. */
  overdue: boolean;
}

/** Where things stand with someone, given every time with them, past and planned. */
export function standing(
  r: Rhythm,
  contacts: Interval[],
  now: number,
  zone: string
): Standing {
  const past = contacts.filter((c) => c.start <= now).map((c) => c.start);
  const ahead = contacts.filter((c) => c.start > now).map((c) => c.start);
  const lastAt = past.length ? Math.max(...past) : null;
  const nextAt = ahead.length ? Math.min(...ahead) : null;
  const week = weekOf(now, zone);
  const following = weekOf(week.end + DAY, zone);
  if (r.weeks === 1) {
    const count = (w: Interval) =>
      contacts.filter((c) => c.start >= w.start && c.start < w.end).length;
    // Late in a week there are only so many days left to do it on.
    const daysLeft = Math.ceil((week.end - now) / DAY);
    return {
      lastAt,
      nextAt,
      missing: [
        Math.min(daysLeft, Math.max(0, r.times - count(week))),
        Math.max(0, r.times - count(following)),
      ],
      dueAt: null,
      overdue: false,
    };
  }
  const dueAt = DateTime.fromMillis(lastAt ?? r.createdAt, { zone })
    .plus({ weeks: r.weeks })
    .toMillis();
  const due = (w: Interval) => (nextAt === null && dueAt < w.end ? 1 : 0);
  return {
    lastAt,
    nextAt,
    missing: [due(week), due(week) ? 0 : due(following)],
    dueAt,
    overdue: nextAt === null && dueAt < now,
  };
}

export interface SlotSearch {
  hours: Hours;
  zone: string;
  /** Slots lie between these two. */
  from: number;
  to: number;
  minutes: number;
  /** What is on already: calendars, events, and time kept for people. */
  taken: Interval[];
}

/**
 * One stretch on each day that could be kept for someone: the evening once
 * work is over, or on a day without work the afternoon. A long day whose
 * evening is too short has none.
 */
export function openSlots(s: SlotSearch): Interval[] {
  const out: Interval[] = [];
  let day = DateTime.fromMillis(s.from, { zone: s.zone }).startOf('day');
  for (; day.toMillis() < s.to; day = day.plus({ days: 1 })) {
    // Time reserved for your own things gives way. Work does not.
    const ends = rangesOn(s.hours, day.toISODate()!)
      .filter((r) => !r.strict)
      .map((r) => Number(r.end.slice(0, 2)) * 60 + Number(r.end.slice(3)));
    const starts = ends.length
      ? [Math.max(EVENING, Math.max(...ends) + AFTER_WORK)]
      : FREE_DAY;
    for (const minute of starts) {
      if (minute + s.minutes > LATEST) continue;
      const start = day
        .set({ hour: Math.floor(minute / 60), minute: minute % 60 })
        .toMillis();
      const end = start + s.minutes * MIN;
      if (start < s.from || end > s.to) continue;
      if (s.taken.some((t) => t.start < end && t.end > start)) continue;
      out.push({ start, end });
      break;
    }
  }
  return out;
}
