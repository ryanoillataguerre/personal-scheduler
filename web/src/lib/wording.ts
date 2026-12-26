// What the app says about tasks, habits and the plan. Pure functions of the
// state, so the wording can be tested without a browser.
import type { Habit, Hours, State, Task, WeekFit } from '@/types/api';
import {
  clockText,
  dayKey,
  daysText,
  dur,
  horizonKey,
  plural,
  shortDate,
  when,
} from './format';

const DAY_MS = 86_400_000;

/** Names given to blocks of hours on the Hours page. */
export const blockNames = (hours: Hours): string[] =>
  [
    ...new Set(
      [
        ...Object.values(hours.weekly).flat(),
        ...Object.values(hours.overrides).flat(),
        ...(hours.types ?? []).flatMap((t) => t.ranges),
      ]
        .map((r) => r.name)
        .filter((n): n is string => !!n)
    ),
  ].sort();

export const blocksText = (list: string[]): string =>
  list.length ? `in ${list.join(' or ')}` : '';

/** Every tag in use, on one-off tasks and on habits. */
export const allTags = (S: Pick<State, 'tasks' | 'habits'>): string[] =>
  [
    ...new Set([
      ...S.tasks.filter((t) => !t.habitId).flatMap((t) => t.tags),
      ...S.habits.flatMap((h) => h.tags),
    ]),
  ].sort();

/** The filter in effect for a list: the chosen tag, if anything in the list still has it. */
export const activeTag = (
  items: { tags: string[] }[],
  tagFilter: string | null
): string | null =>
  tagFilter && items.some((i) => i.tags.includes(tagFilter)) ? tagFilter : null;

/** True while a task is being held for a start date that has not come. */
export const waiting = (t: Task, now: number, zone: string): boolean =>
  t.status === 'open' && Boolean(t.startDate) && t.startDate! > dayKey(now, zone);

type PlanState = Pick<State, 'now' | 'settings' | 'plan'>;

/** Wording for a task's deadline, and whether it needs attention. */
export function dueInfo(
  t: Task,
  S: PlanState,
  locale?: string
): { text: string; warn: boolean } | null {
  if (!t.dueDate) return null;
  const zone = S.settings.zone;
  const today = dayKey(S.now, zone);
  const date = shortDate(t.dueDate, locale);
  const open = t.status === 'open';
  if (open && t.dueDate < today) {
    return { text: `Overdue, was due ${date}`, warn: true };
  }
  const label =
    t.dueDate === today
      ? 'Due today'
      : t.dueDate === dayKey(S.now + DAY_MS, zone)
        ? 'Due tomorrow'
        : `Due ${date}`;
  if (open && S.plan.late.includes(t.id)) {
    return { text: `${label}, won't be finished in time`, warn: true };
  }
  if (open && S.plan.urgent.includes(t.id)) {
    return { text: `${label}, moved to the front`, warn: false };
  }
  return { text: label, warn: false };
}

/**
 * The minutes of each one-off task that found no room in the plan, by task id.
 * Habits report theirs through their own progress.
 */
export function noRoomMinutes(
  S: Pick<State, 'now' | 'settings' | 'plan' | 'tasks'>
): Map<string, number> {
  const zone = S.settings.zone;
  const tasks = new Map(S.tasks.map((t) => [t.id, t]));
  const horizon = horizonKey(S.now, S.settings.horizonDays, zone);
  const out = new Map<string, number>();
  for (const u of S.plan.unscheduled) {
    const t = tasks.get(u.taskId);
    if (!t || t.habitId || t.status !== 'open') continue;
    // A task waiting for a start date beyond the plan is not short of room.
    if (waiting(t, S.now, zone) && t.startDate! > horizon) continue;
    out.set(t.id, u.minutes);
  }
  return out;
}

/** Why a task found no room, with what would help, or null when nothing says. */
export function whyNoRoom(
  S: Pick<State, 'plan'>,
  t: Pick<Task, 'id' | 'blocks' | 'minChunkMin'>
): string | null {
  const why = S.plan.unscheduled.find((u) => u.taskId === t.id)?.why;
  if (why === 'hours') {
    return t.blocks.length ? `No hours named ${t.blocks.join(' or ')}` : 'No hours it can go in';
  }
  if (why === 'gap') return `No free stretch of ${dur(t.minChunkMin)}`;
  if (why === 'full') return 'Other work has the time';
  return null;
}

/** Whether a week fits: what is open in it, and what has to happen. */
export function fitText(week: WeekFit): { text: string; over: boolean } {
  const over = week.mustMin - week.openMin;
  const open = `${week.openMin ? dur(week.openMin) : 'no hours'} open, ${
    week.mustMin ? `${dur(week.mustMin)} has to happen` : 'nothing due'
  }`;
  return over > 0
    ? {
        text: `${open}. That is ${dur(over)} too much: move a deadline, shorten something or make a day longer.`,
        over: true,
      }
    : { text: `${open}.`, over: false };
}

/** Open tasks that came off the plan three times: worth asking about. */
export const stuckTasks = (S: Pick<State, 'tasks'>): Task[] =>
  S.tasks.filter((t) => t.status === 'open' && !t.habitId && !t.fixedAt && t.missedCount >= 3);

/** True when a habit has work this day or week that found no room in the plan. */
export const habitNoRoom = (h: Habit): boolean =>
  h.active && h.progress.noRoomMin > 0;

/** The notice for tasks that will miss their deadline, or null. */
export function lateNotice(
  S: Pick<State, 'now' | 'settings' | 'plan' | 'tasks'>,
  locale?: string
): string | null {
  const tasks = new Map(S.tasks.map((t) => [t.id, t]));
  const late = S.plan.late
    .map((id) => tasks.get(id))
    .filter((t): t is Task => !!t && t.status === 'open');
  if (!late.length) return null;
  const names = late
    .map(
      (t) =>
        `${t.title} (${dueInfo(t, S, locale)!.text.split(',')[0].toLowerCase()})`
    )
    .join(', ');
  return `Won't be finished by the deadline: ${names}. It's planned first; free up hours or move the deadline.`;
}

/** How a habit repeats, in words. */
export function habitRepeats(h: Habit, locale?: string): string {
  const on = h.days.length ? daysText(h.days) : '';
  const between = h.timeFrom
    ? `, between ${clockText(h.timeFrom, locale)} and ${clockText(h.timeTo!, locale)}`
    : '';
  if (h.kind === 'daily') {
    const every = on
      ? `Every ${on.startsWith('week') ? on.slice(0, -1) : on}`
      : 'Every day';
    return `${every}, ${dur(h.sessionMin)}${between}`;
  }
  const onDays = on ? `, on ${on}` : '';
  if (h.kind === 'days') {
    return `${plural(h.daysPerWeek, 'day')} a week, ${dur(h.sessionMin)} each${onDays}${between}`;
  }
  return `${dur(h.weeklyMin)} a week${h.maxPerDayMin ? `, up to ${dur(h.maxPerDayMin)} a day` : ''}${onDays}${between}`;
}

/** Two lines about how a habit is going: this week's progress, and what comes next. */
export function habitStatus(
  h: Habit,
  now: number,
  zone: string,
  locale?: string
): [string, string] {
  const p = h.progress;
  if (!h.active) return ['Paused', ''];
  const span = h.kind === 'daily' ? 'today' : 'this week';
  let week: string;
  if (!p.weekTargetMin) week = 'Starts next week';
  else if (h.kind === 'hours') {
    week = `This week: ${dur(p.weekDoneMin)} of ${dur(p.weekTargetMin)}`;
  } else {
    week = `This week: ${Math.floor(p.weekDoneMin / h.sessionMin)} of ${plural(Math.round(p.weekTargetMin / h.sessionMin), 'day')}`;
  }
  const nextAt = p.nextStart ? when(p.nextStart, now, zone, locale) : null;
  let next: string;
  // Days of a days-a-week habit that found no room, when others still did or
  // are already done: "No room left" is kept for when none of the rest fits.
  const missedDays =
    h.kind === 'days' && p.noRoomMin < p.weekTargetMin - p.weekDoneMin
      ? Math.ceil(p.noRoomMin / h.sessionMin)
      : 0;
  if (missedDays > 0) {
    next = `${missedDays} of ${plural(Math.round(p.weekTargetMin / h.sessionMin), 'day')} unscheduled ${span}`;
    if (nextAt) next += `, next ${nextAt}`;
  } else if (p.noRoomMin > 0) {
    next =
      h.kind === 'hours'
        ? `No room for ${dur(p.noRoomMin)} of it ${span}`
        : `No room left ${span}`;
  } else if (p.current === 'done') next = `Done for ${span}`;
  else if (nextAt) next = `Next: ${nextAt}`;
  else next = 'Nothing planned';
  if (p.current === 'done' && nextAt) next += `, next ${nextAt}`;
  return [week, next];
}
