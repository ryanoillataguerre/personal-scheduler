// Edits to the hours on the Hours tab. Pure: each takes what is there and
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
  return { ...r, start, end };
}

/** Rename a range. A block with no name can't be picked, so it can't be reserved either. */
export function withName(r: HourRange, raw: string): HourRange {
  const name = raw.replace(/,/g, ' ').trim().toLowerCase() || null;
  return { ...r, name, strict: name ? r.strict : false };
}
