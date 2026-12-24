import { DateTime } from 'luxon';

// The arithmetic of the Review screen, apart from the database: given what
// was done, missed and skipped, what did today and each recent week add up
// to? It takes plain rows so it can be tested without one.

const MIN = 60_000;

export interface DoneRow {
  taskId: string;
  habitId: string | null;
  title: string;
  tags: string[];
  start: number;
  /** Minutes credited for the block. */
  minutes: number;
}

export interface OutcomeRow {
  id: string;
  taskId: string | null;
  habitId: string | null;
  title: string;
  kind: 'missed' | 'skipped';
  start: number;
  end: number;
}

/** One occurrence of a habit: a day of a daily one, a week of the others. */
export interface OccurrenceRow {
  habitId: string;
  title: string;
  kind: 'daily' | 'days' | 'hours';
  sessionMin: number;
  periodStart: number;
  durationMin: number;
  doneMin: number;
}

export interface FinishedRow {
  completedAt: number;
}

export interface TodayItem {
  title: string;
  habitId: string | null;
  taskId: string;
  minutes: number;
}

export interface HabitWeek {
  habitId: string;
  title: string;
  kind: 'daily' | 'days' | 'hours';
  sessionMin: number;
  doneMin: number;
  targetMin: number;
}

export interface ReviewWeek {
  /** The Monday the week starts on, "YYYY-MM-DD". */
  start: string;
  doneMin: number;
  missed: number;
  skipped: number;
  tasksDone: number;
  habits: HabitWeek[];
}

export interface Review {
  now: number;
  today: {
    doneMin: number;
    /** What the time went on, most first. */
    items: TodayItem[];
    byTag: { tag: string; minutes: number }[];
    /** Blocks that came off today's plan undone, in time order. */
    outcomes: OutcomeRow[];
  };
  /** This week first, then each week before it. */
  weeks: ReviewWeek[];
}

/** How many weeks the Review screen looks back over, this one included. */
export const REVIEW_WEEKS = 6;

/** Where the weeks looked back over begin: a Monday, at midnight. */
export const reviewFrom = (now: number, zone: string): number =>
  DateTime.fromMillis(now, { zone })
    .startOf('week')
    .minus({ weeks: REVIEW_WEEKS - 1 })
    .toMillis();

export function summarize(input: {
  now: number;
  zone: string;
  done: DoneRow[];
  outcomes: OutcomeRow[];
  occurrences: OccurrenceRow[];
  finished: FinishedRow[];
}): Review {
  const { now, zone } = input;
  const dayOf = (ms: number) => DateTime.fromMillis(ms, { zone }).toISODate()!;
  const weekOf = (ms: number) =>
    DateTime.fromMillis(ms, { zone }).startOf('week').toISODate()!;
  const today = dayOf(now);

  // Today. A habit's blocks are one line however many there were.
  const items = new Map<string, TodayItem>();
  const tags = new Map<string, number>();
  let doneToday = 0;
  for (const b of input.done) {
    if (dayOf(b.start) !== today) continue;
    doneToday += b.minutes;
    const key = b.habitId ?? b.taskId;
    const item = items.get(key) ?? {
      title: b.title,
      habitId: b.habitId,
      taskId: b.taskId,
      minutes: 0,
    };
    item.minutes += b.minutes;
    items.set(key, item);
    for (const tag of b.tags) tags.set(tag, (tags.get(tag) ?? 0) + b.minutes);
  }

  // The weeks, this one first.
  const first = DateTime.fromMillis(now, { zone }).startOf('week');
  const weeks: ReviewWeek[] = [];
  const byStart = new Map<string, ReviewWeek>();
  for (let i = 0; i < REVIEW_WEEKS; i++) {
    const week: ReviewWeek = {
      start: first.minus({ weeks: i }).toISODate()!,
      doneMin: 0,
      missed: 0,
      skipped: 0,
      tasksDone: 0,
      habits: [],
    };
    weeks.push(week);
    byStart.set(week.start, week);
  }
  for (const b of input.done) {
    const week = byStart.get(weekOf(b.start));
    if (week) week.doneMin += b.minutes;
  }
  for (const o of input.outcomes) {
    const week = byStart.get(weekOf(o.start));
    if (week) week[o.kind] += 1;
  }
  for (const t of input.finished) {
    const week = byStart.get(weekOf(t.completedAt));
    if (week) week.tasksDone += 1;
  }
  const habitWeeks = new Map<string, HabitWeek>();
  for (const o of input.occurrences) {
    const start = weekOf(o.periodStart);
    const week = byStart.get(start);
    if (!week) continue;
    const key = `${start}:${o.habitId}`;
    let mine = habitWeeks.get(key);
    if (!mine) {
      mine = {
        habitId: o.habitId,
        title: o.title,
        kind: o.kind,
        sessionMin: o.sessionMin,
        doneMin: 0,
        targetMin: 0,
      };
      habitWeeks.set(key, mine);
      week.habits.push(mine);
    }
    // Time past what was asked counts in full, except that a day of a daily
    // habit is one day however long it ran. The Habits page counts the same way.
    mine.doneMin +=
      o.kind === 'daily'
        ? Math.min(o.doneMin, o.durationMin || o.sessionMin)
        : o.doneMin;
    mine.targetMin += o.durationMin;
  }
  for (const week of weeks) {
    week.habits.sort((a, b) => a.title.localeCompare(b.title));
  }

  return {
    now,
    today: {
      doneMin: doneToday,
      items: [...items.values()].sort(
        (a, b) => b.minutes - a.minutes || a.title.localeCompare(b.title)
      ),
      byTag: [...tags.entries()]
        .map(([tag, minutes]) => ({ tag, minutes }))
        .sort((a, b) => b.minutes - a.minutes || a.tag.localeCompare(b.tag)),
      outcomes: input.outcomes
        .filter((o) => dayOf(o.start) === today)
        .sort((a, b) => a.start - b.start),
    },
    weeks,
  };
}

export const blockMinutes = (b: {
  start: Date;
  end: Date;
  creditMin: number | null;
}): number =>
  b.creditMin ?? Math.round((b.end.getTime() - b.start.getTime()) / MIN);
