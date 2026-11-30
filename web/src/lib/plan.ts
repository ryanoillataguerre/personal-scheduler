// The Plan tab's days: each day's blocks, held in the hours they sit in.
// Pure functions of the state, so they can be tested without a browser.
import type { Block, HourRange, Hours } from '@/types/api';
import {
  clockText,
  dayKey,
  minuteOfDay,
  rangesOn,
  type WeekRange,
} from './format';

/** One stretch of a day on the Plan tab. */
export interface PlanSection {
  /** The hours that hold these blocks, or null for blocks outside any hours. */
  range: WeekRange | null;
  blocks: Block[];
}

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
 * unless they are already over.
 */
export function daySections(
  blocks: Block[],
  hours: Hours,
  date: string,
  now: number,
  zone: string
): PlanSection[] {
  const today = dayKey(now, zone);
  const nowMin = minuteOfDay(now, zone);
  const over = (r: WeekRange) =>
    date < today || (date === today && r.b <= nowMin);

  const held = rangesOn(hours, date)
    .sort((x, y) => x.a - y.a || x.b - y.b)
    .map((range) => ({ range, at: range.a, blocks: [] as Block[] }));
  const all: (PlanSection & { at: number })[] = [...held];
  for (const b of blocks) {
    const m = minuteOfDay(b.start, zone);
    const home = held.find((s) => s.range.a <= m && m < s.range.b);
    if (home) home.blocks.push(b);
    else all.push({ range: null, at: m, blocks: [b] });
  }

  const sections: PlanSection[] = [];
  for (const s of all.sort((x, y) => x.at - y.at)) {
    if (s.range && !s.blocks.length && over(s.range)) continue;
    const last = sections.at(-1);
    // Blocks outside any hours that follow one another share a section.
    if (!s.range && last && !last.range) last.blocks.push(...s.blocks);
    else sections.push({ range: s.range, blocks: s.blocks });
  }
  return sections;
}
