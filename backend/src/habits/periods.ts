// The calendar arithmetic behind habits: which days and weeks a habit covers,
// which days it may be done on, and how much it asks for. No database here.
import type { Habit, HabitKind } from '@prisma/client';
import { DateTime } from 'luxon';

export interface Period {
  start: number;
  end: number;
}

/** The days (daily habits) or Monday-to-Sunday weeks (the rest) from now to the horizon. */
export function periodsFor(
  kind: HabitKind,
  now: number,
  zone: string,
  horizonDays: number
): Period[] {
  const today = DateTime.fromMillis(now, { zone }).startOf('day');
  const horizonEnd = today.plus({ days: horizonDays });
  const unit = kind === 'Daily' ? 'day' : 'week';
  const out: Period[] = [];
  for (let p = today.startOf(unit); p < horizonEnd; p = p.plus({ [unit]: 1 })) {
    out.push({ start: p.toMillis(), end: p.plus({ [unit]: 1 }).toMillis() });
  }
  return out;
}

/** The ISO weekdays a habit is kept to, or null when any day will do. */
export const habitWeekdays = (h: Pick<Habit, 'days'>): number[] | null => {
  const list = h.days.filter((n) => Number.isInteger(n) && n >= 1 && n <= 7);
  return list.length ? list : null;
};

export interface HabitDay {
  /** Local date, "YYYY-MM-DD". */
  date: string;
  /** The habit's set time on that day, when it has one. */
  window: { start: number; end: number } | null;
}

/** The days inside [from, to) that a habit may be done on, with its set time if any. */
export function habitDays(
  h: Pick<Habit, 'days' | 'timeFrom' | 'timeTo'>,
  from: number,
  to: number,
  zone: string
): HabitDay[] {
  const weekdays = habitWeekdays(h);
  const out: HabitDay[] = [];
  for (
    let d = DateTime.fromMillis(from, { zone }).startOf('day');
    d.toMillis() < to;
    d = d.plus({ days: 1 })
  ) {
    if (weekdays && !weekdays.includes(d.weekday)) continue;
    let window: HabitDay['window'] = null;
    if (h.timeFrom && h.timeTo) {
      const [fh, fm] = h.timeFrom.split(':').map(Number);
      const [th, tm] = h.timeTo.split(':').map(Number);
      window = {
        start: d.set({ hour: fh, minute: fm }).toMillis(),
        end: d.set({ hour: th, minute: tm }).toMillis(),
      };
    }
    out.push({ date: d.toISODate()!, window });
  }
  return out;
}

/**
 * Minutes a habit asks for in one period. A weekly habit created partway
 * through a week asks for a share of that first week, counted in the days it
 * can still be done on.
 */
export function targetFor(
  h: Pick<
    Habit,
    | 'kind'
    | 'days'
    | 'timeFrom'
    | 'timeTo'
    | 'sessionMin'
    | 'daysPerWeek'
    | 'weeklyMin'
    | 'minChunkMin'
    | 'createdAt'
  >,
  period: Period,
  zone: string
): number {
  const all = habitDays(h, period.start, period.end, zone);
  if (h.kind === 'Daily') return all.length ? h.sessionMin : 0; // not one of its days
  const createdAt = h.createdAt.getTime();
  const left =
    createdAt > period.start ? habitDays(h, createdAt, period.end, zone) : all;
  if (!all.length || !left.length) return 0;
  const share = left.length / all.length;
  if (h.kind === 'Days') {
    return (
      Math.min(h.daysPerWeek, left.length, Math.round(h.daysPerWeek * share)) *
      h.sessionMin
    );
  }
  const total = Math.round((h.weeklyMin * share) / 5) * 5;
  return total < Math.min(h.minChunkMin, h.weeklyMin) ? 0 : total;
}

/** How one occurrence of the habit is constrained when it is planned. */
export function shape(
  h: Pick<Habit, 'kind' | 'sessionMin' | 'minChunkMin' | 'maxPerDayMin'>
) {
  if (h.kind === 'Hours') {
    return {
      minChunk: h.minChunkMin,
      maxChunk: null,
      maxPerDay: h.maxPerDayMin,
    };
  }
  // Daily and Days: one sitting of exactly the session length, at most once a day
  return {
    minChunk: h.sessionMin,
    maxChunk: h.sessionMin,
    maxPerDay: h.sessionMin,
  };
}
