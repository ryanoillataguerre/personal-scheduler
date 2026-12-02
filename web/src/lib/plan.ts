// The Plan tab's days: each day's blocks, held in the hours they sit in.
// Pure functions of the state, so they can be tested without a browser.
import type { Block, HourRange, Hours } from '@/types/api';
import {
  clockText,
  dayKey,
  hhmm,
  minuteOfDay,
  rangesOn,
  type WeekRange,
} from './format';

/** Busy time on the calendar inside a stretch of hours, in minutes since midnight. */
export interface BusySpan {
  a: number;
  b: number;
}

/** One stretch of a day on the Plan tab. */
export interface PlanSection {
  /** The hours that hold these blocks, or null for blocks outside any hours. */
  range: WeekRange | null;
  blocks: Block[];
  /** The calendar's busy time inside the hours that is still to come, in time order. */
  busy: BusySpan[];
}

/** When busy time runs: "5:00 PM – 6:00 PM". */
export const busyText = (s: BusySpan, locale?: string): string =>
  `${clockText(hhmm(s.a), locale)} – ${clockText(hhmm(s.b), locale)}`;

/** The part of each busy interval that falls on a date, in minutes since midnight. */
function busyOn(
  busy: { start: number; end: number }[],
  date: string,
  zone: string
): BusySpan[] {
  const out: BusySpan[] = [];
  for (const i of busy) {
    const from = dayKey(i.start, zone);
    // An interval that ends at midnight ends on the day before.
    const to = dayKey(i.end - 1, zone);
    if (i.end <= i.start || to < date || from > date) continue;
    out.push({
      a: from < date ? 0 : minuteOfDay(i.start, zone),
      b: to > date ? 1440 : minuteOfDay(i.end - 1, zone) + 1,
    });
  }
  return out;
}

/**
 * Whether a block is too short for its title and length to sit on two lines.
 * The Plan tab draws time to scale (--per-min in globals.css, 6rem an hour),
 * and two lines with the gap under them need about 4.4rem, so a block under
 * 45 minutes puts both on one line.
 */
export const shortBlock = (minutes: number): boolean => minutes < 45;

/** What a stretch of hours is called on the Plan tab. */
export const rangeName = (r: HourRange): string => r.name || 'Open hours';

/** When a stretch of hours runs: "9:00 AM – 12:00 PM". Hours to 23:59 run to midnight. */
export const rangeText = (r: HourRange, locale?: string): string =>
  `${clockText(r.start, locale)} – ${r.end === '23:59' ? 'midnight' : clockText(r.end, locale)}`;

/**
 * Split a day's blocks (in time order) into the day's hours, in time order.
 * A block belongs to the hours it starts in. Blocks that start outside any
 * hours, such as time logged late in the evening, stand on their own between
 * them. Hours with nothing in them are kept, to show what is still free,
 * unless they are already over. Each stretch of hours also carries the
 * calendar's busy time inside it, which is why nothing is planned there.
 */
export function daySections(
  blocks: Block[],
  hours: Hours,
  date: string,
  now: number,
  zone: string,
  busy: { start: number; end: number }[] = []
): PlanSection[] {
  const today = dayKey(now, zone);
  const nowMin = minuteOfDay(now, zone);
  const over = (r: WeekRange) =>
    date < today || (date === today && r.b <= nowMin);

  const held = rangesOn(hours, date)
    .sort((x, y) => x.a - y.a || x.b - y.b)
    .map((range) => ({ range, at: range.a, blocks: [] as Block[] }));
  const all: (Omit<PlanSection, 'busy'> & { at: number })[] = [...held];
  for (const b of blocks) {
    const m = minuteOfDay(b.start, zone);
    const home = held.find((s) => s.range.a <= m && m < s.range.b);
    if (home) home.blocks.push(b);
    else all.push({ range: null, at: m, blocks: [b] });
  }

  // Busy time that is over is left out, as hours that are over are.
  const spans = busyOn(busy, date, zone).filter(
    (s) => date > today || s.b > nowMin
  );
  const within = (r: WeekRange): BusySpan[] =>
    spans
      .map((s) => ({ a: Math.max(s.a, r.a), b: Math.min(s.b, r.b) }))
      .filter((s) => s.b > s.a)
      .sort((x, y) => x.a - y.a);

  const sections: PlanSection[] = [];
  for (const s of all.sort((x, y) => x.at - y.at)) {
    if (s.range && !s.blocks.length && over(s.range)) continue;
    const last = sections.at(-1);
    // Blocks outside any hours that follow one another share a section.
    if (!s.range && last && !last.range) last.blocks.push(...s.blocks);
    else
      sections.push({
        range: s.range,
        blocks: s.blocks,
        busy: s.range ? within(s.range) : [],
      });
  }
  return sections;
}
