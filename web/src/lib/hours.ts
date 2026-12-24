// Edits to the hours on the Hours page. Pure: each takes what is there and
// returns what should replace it, leaving the original alone.
import type { HourRange } from '@/types/api';
import { hhmm, toMinutes } from './format';

/** The range "Add hours" appends: three hours on from the last one, or 09:00 to 12:00. */
export function nextRange(list: HourRange[]): HourRange {
  const last = list[list.length - 1];
  const start = last ? last.end : '09:00';
  const [hh, mm] = start.split(':').map(Number);
  const end = `${String(Math.min(23, hh + 3)).padStart(2, '0')}:${hh + 3 > 23 ? '59' : String(mm).padStart(2, '0')}`;
  return { start, end, name: null, strict: false };
}

/** Change when a range starts. Moving the start past the end pushes the end an hour on. */
export function withStart(r: HourRange, start: string): HourRange {
  const end =
    r.end <= start ? hhmm(Math.min(1439, toMinutes(start) + 60)) : r.end;
  return withFree({ ...r, start, end }, r.freeMin ?? 0);
}

/** Change when a range ends. */
export const withEnd = (r: HourRange, end: string): HourRange =>
  withFree({ ...r, end }, r.freeMin ?? 0);

/** How long a range runs, in minutes. */
export const rangeMinutes = (r: Pick<HourRange, 'start' | 'end'>): number =>
  toMinutes(r.end) - toMinutes(r.start);

/**
 * Set how much of a range is kept free of planned work: nothing, or as much
 * as the range has at most.
 */
export function withFree(r: HourRange, minutes: number): HourRange {
  const next = { ...r };
  delete next.freeMin;
  const free = Math.min(Math.max(0, minutes), rangeMinutes(r));
  return free > 0 ? { ...next, freeMin: free } : next;
}

/**
 * Whether a range's free time is kept at its start (a range that sits mostly
 * in the morning: its middle is before noon) or at its end (any later one).
 * The server plans by the same rule, in hours.ts.
 */
export const freeAtStart = (r: Pick<HourRange, 'start' | 'end'>): boolean =>
  toMinutes(r.start) + toMinutes(r.end) < 2 * 12 * 60;

/** The amounts "Keep free" offers on a range: the usual ones that fit, and the one it has. */
export function freeChoices(r: HourRange): number[] {
  const fits = [15, 30, 45, 60, 90, 120, 180, 240].filter(
    (m) => m <= rangeMinutes(r)
  );
  return [...new Set([...fits, ...(r.freeMin ? [r.freeMin] : [])])].sort(
    (a, b) => a - b
  );
}

/** Rename a range. A block with no name can't be picked, so it can't be reserved either. */
export function withName(r: HourRange, raw: string): HourRange {
  const name = raw.replace(/,/g, ' ').trim().toLowerCase() || null;
  return { ...r, name, strict: name ? r.strict : false };
}
