import { Habit, HabitKind } from '@prisma/client';

/** How a habit repeats, as the API spells it. */
export type HabitKindDto = 'daily' | 'days' | 'hours';

export const KIND_TO_DB: Record<HabitKindDto, HabitKind> = {
  daily: 'Daily',
  days: 'Days',
  hours: 'Hours',
};

/** What the app may set on a habit, once checked. */
export interface HabitInput {
  title: string;
  /** daily: every day. days: some days each week. hours: a weekly total. */
  kind: HabitKindDto;
  priority: number;
  /** Length of one sitting, for daily and days. */
  sessionMin: number;
  /** How many days each week, for days. */
  daysPerWeek: number;
  /** Weekly total, for hours. */
  weeklyMin: number;
  /** Smallest piece, for hours. */
  minChunkMin: number;
  /** Most in one day, for hours. Null for no limit. */
  maxPerDayMin: number | null;
  /** Named blocks of hours it may go in. Empty for any. */
  blocks: string[];
  /** Labels for organizing and filtering. Its occurrences carry them too. */
  tags: string[];
  /** What to do in it, or anything to remember. Shown on its calendar events. */
  notes: string;
  /** ISO weekdays it is kept to. Empty for any day. */
  days: number[];
  /** A set time of day, "HH:MM". Both null for none. */
  timeFrom: string | null;
  timeTo: string | null;
}

/** Progress, for the Habits page. */
export interface HabitProgress {
  /**
   * Minutes done and asked for in the current Monday-to-Sunday week. Done can
   * pass what was asked when extra time is logged.
   */
  weekDoneMin: number;
  weekTargetMin: number;
  /** Start of the next planned block, if any. Epoch milliseconds. */
  nextStart: number | null;
  /** State of today's (daily) or this week's occurrence. */
  current: 'open' | 'done' | 'lapsed' | 'none';
  /** Minutes of the current occurrence that found no room. */
  noRoomMin: number;
}

/** A habit as the API returns it. */
export interface HabitDto extends HabitInput {
  id: string;
  /** False while paused. */
  active: boolean;
}

export const toHabitDto = (h: Habit): HabitDto => ({
  id: h.id,
  title: h.title,
  kind: h.kind.toLowerCase() as HabitKindDto,
  priority: h.priority,
  sessionMin: h.sessionMin,
  daysPerWeek: h.daysPerWeek,
  weeklyMin: h.weeklyMin,
  minChunkMin: h.minChunkMin,
  maxPerDayMin: h.maxPerDayMin,
  blocks: h.allowedBlocks,
  tags: h.tags,
  notes: h.notes,
  days: h.days,
  timeFrom: h.timeFrom,
  timeTo: h.timeTo,
  active: h.active,
});
