// The week on the main screen: which days to show, and where each thing on
// them goes. Pure functions of the state, so they can be tested without a
// browser.
import type { Block, CalendarEvent, Kept, State, Task } from '@/types/api';
import { dayKey, minuteOfDay, rangesOn, type WeekRange } from './format';
import { addDays } from './parse';

/** Something drawn on a day, in minutes since midnight. */
export interface Item {
  key: string;
  a: number;
  b: number;
  /** Null for time a calendar has taken. */
  block: Block | null;
  task: Task | null;
  /** What a calendar has there, when its events are read and not only its busy time. */
  event: CalendarEvent | null;
  /** Time kept for someone. */
  kept: Kept | null;
  /** Side by side with what it overlaps: which column, and of how many. */
  lane: number;
  lanes: number;
}

export interface Day {
  date: string;
  hours: WeekRange[];
  items: Item[];
  /** What goes on all day, shown above the hours. */
  allDay: CalendarEvent[];
}

const NOTHING = { block: null, task: null, event: null, kept: null, lane: 0, lanes: 1 };

/** A stretch of time as dates and minutes since midnight, at both ends. */
interface Span {
  from: string;
  to: string;
  a: number;
  b: number;
}

/**
 * Work out where each stretch of time falls, once for all the days it is then
 * looked for on. Reading a clock in a time zone is the slow part of this.
 */
const spans = <T extends { start: number; end: number }>(
  list: T[],
  zone: string
): { it: T; span: Span }[] =>
  list
    .filter((s) => s.end > s.start)
    .map((it) => ({
      it,
      span: {
        from: dayKey(it.start, zone),
        // One that ends at midnight ends on the day before.
        to: dayKey(it.end - 1, zone),
        a: minuteOfDay(it.start, zone),
        b: minuteOfDay(it.end - 1, zone) + 1,
      },
    }));

/** The part of it that falls on a date, in minutes since midnight. */
const onDay = (s: Span, date: string): { a: number; b: number } | null =>
  s.to < date || s.from > date
    ? null
    : { a: s.from < date ? 0 : s.a, b: s.to > date ? 1440 : s.b };

/** The parts of these stretches of time that no event accounts for. */
export function unexplained(
  busy: { start: number; end: number }[],
  events: Pick<CalendarEvent, 'start' | 'end' | 'blocks'>[]
): { start: number; end: number }[] {
  let left = busy;
  for (const e of events) {
    if (!e.blocks) continue;
    left = left.flatMap((b) =>
      e.end <= b.start || e.start >= b.end
        ? [b]
        : [
            { start: b.start, end: e.start },
            { start: e.end, end: b.end },
          ].filter((p) => p.end > p.start)
    );
  }
  return left;
}

/** Give things that overlap a column each. Expects them in time order. */
function setLanes(items: Item[]): void {
  let group: Item[] = [];
  let end = -1;
  const close = () => {
    const lanes = Math.max(0, ...group.map((i) => i.lane)) + 1;
    for (const i of group) i.lanes = lanes;
    group = [];
    end = -1;
  };
  for (const i of items) {
    if (i.a >= end) close();
    while (group.some((o) => o.lane === i.lane && o.b > i.a)) i.lane++;
    group.push(i);
    end = Math.max(end, i.b);
  }
  close();
}

/**
 * Every day of the plan, from today, that has hours or something on it. Today
 * is always there. A free weekend is not worth the width it would take.
 */
export function planDays(
  S: Pick<
    State,
    'now' | 'settings' | 'hours' | 'blocks' | 'tasks' | 'plan' | 'events' | 'kept'
  >
): Day[] {
  const zone = S.settings.zone;
  const today = dayKey(S.now, zone);
  const tasks = new Map(S.tasks.map((t) => [t.id, t]));
  const last = S.blocks.reduce(
    (max, b) => {
      const key = dayKey(b.start, zone);
      return key > max ? key : max;
    },
    addDays(today, S.settings.horizonDays - 1)
  );
  const days: Day[] = [];
  const blocks = spans(S.blocks, zone);
  const keptTime = spans(S.kept, zone);
  const events = spans(S.events, zone);
  const busyTime = spans(unexplained(S.plan.busy, S.events), zone);
  for (let date = today; date <= last; date = addDays(date, 1)) {
    const items: Item[] = [];
    for (const { it: block, span } of blocks) {
      const task = tasks.get(block.taskId);
      const at = task && onDay(span, date);
      if (at) items.push({ ...NOTHING, key: block.id, ...at, block, task });
    }
    for (const { it: kept, span } of keptTime) {
      const at = onDay(span, date);
      if (at) items.push({ ...NOTHING, key: kept.id, ...at, kept });
    }
    const allDay: CalendarEvent[] = [];
    for (const { it: event, span } of events) {
      const at = onDay(span, date);
      if (!at) continue;
      if (event.allDay) allDay.push(event);
      else
        items.push({ ...NOTHING, key: event.id, ...at, event });
    }
    for (const { it: busy, span } of busyTime) {
      const at = onDay(span, date);
      if (at)
        items.push({ ...NOTHING, key: `busy-${busy.start}`, ...at });
    }
    items.sort((x, y) => x.a - y.a || y.b - x.b);
    setLanes(items);
    const hours = rangesOn(S.hours, date);
    if (date === today || hours.length || items.some((i) => i.block || i.event || i.kept)) {
      days.push({ date, hours, items, allDay });
    }
  }
  return days;
}

/** The first and last whole hour to draw: the hours in use, with one to spare each side. */
export function hourSpan(days: Day[], nowMinute: number | null): [number, number] {
  const spans = [
    ...days.flatMap((d) => d.hours),
    // An all-day event would stretch the day to midnight for no reason.
    ...days.flatMap((d) => d.items.filter((i) => i.block || i.event || i.kept || i.b - i.a < 720)),
  ];
  if (nowMinute !== null) spans.push({ a: nowMinute, b: nowMinute } as WeekRange);
  if (!spans.length) return [8, 18];
  const lo = Math.floor(Math.min(...spans.map((s) => s.a)) / 60);
  const hi = Math.ceil(Math.max(...spans.map((s) => s.b)) / 60);
  return [Math.max(0, lo - 1), Math.min(24, Math.max(hi + 1, lo + 7))];
}

/** Open one-off tasks as the list shows them: most important first. */
export function openTasks(
  S: Pick<State, 'tasks' | 'blocks'>
): { task: Task; next: number | undefined }[] {
  const next = new Map<string, number>();
  for (const b of S.blocks) {
    if (b.status === 'planned' && !next.has(b.taskId)) next.set(b.taskId, b.start);
  }
  return S.tasks
    .filter((t) => t.status === 'open' && !t.habitId && !t.fixedAt)
    .map((task) => ({ task, next: next.get(task.id) }))
    .sort(
      (x, y) =>
        x.task.priority - y.task.priority ||
        (x.next ?? Infinity) - (y.next ?? Infinity) ||
        x.task.createdAt - y.task.createdAt
    );
}

/** What there is to answer or get on with: a block under way, or one that ended unmarked. */
export const waitingNow = (
  S: Pick<State, 'now' | 'tasks' | 'blocks'>
): { block: Block; task: Task }[] => {
  const tasks = new Map(S.tasks.map((t) => [t.id, t]));
  return S.blocks.flatMap((block) => {
    const task = tasks.get(block.taskId);
    return task && !task.fixedAt && block.status === 'planned' && block.start <= S.now
      ? [{ block, task }]
      : [];
  });
};
