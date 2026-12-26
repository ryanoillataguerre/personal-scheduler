// What to tell someone, and when. Pure functions of their state, so that every
// notification can be tested without a phone. Plain rules decide all of it:
// nothing here waits for a model, or goes quiet because one is down.
import { DateTime } from 'luxon';
import { rangesOn } from '../hours/hours.js';
import type { State } from '../state/types.js';
import { STUCK_AFTER, type TaskDto } from '../tasks/types.js';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export interface Message {
  /** What it is about. The same key is never sent twice. */
  key: string;
  kind: 'Daily' | 'Alert';
  title: string;
  body: string;
  /** The page it opens. */
  url: string;
}

/** How long after its time a notification is still worth sending. */
const LATE = { morning: 3 * HOUR, evening: 2 * HOUR, week: 3 * HOUR };
/** Nothing is sent as an alert before the morning brief or after this hour. */
const QUIET_FROM = 21;
/** An account that has been silent for this long is worth a word. */
const SILENT = 3 * HOUR;

const local = (S: Pick<State, 'settings'>, ms: number) =>
  DateTime.fromMillis(ms, { zone: S.settings.zone });

/** "9 AM", "4:15 PM". */
const clock = (S: State, ms: number): string => {
  const t = local(S, ms);
  return t.toFormat(t.minute ? 'h:mm a' : 'h a', { locale: 'en' });
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

const length = (min: number): string => {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return [h ? `${h} h` : '', m || !h ? `${m} min` : '']
    .filter(Boolean)
    .join(' ');
};

const list = (items: string[]): string =>
  items.length < 2
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;

/** Local midnight to midnight. */
function dayOf(S: State, ms: number) {
  const start = local(S, ms).startOf('day');
  return {
    date: start.toISODate()!,
    start: start.toMillis(),
    end: start.plus({ days: 1 }).toMillis(),
  };
}

type Day = ReturnType<typeof dayOf>;
const on = (day: Day) => (x: { start: number }) =>
  x.start >= day.start && x.start < day.end;

/** What a day is called, when it was set to a kind of day: "Long day". */
function dayName(S: State, date: string): string | null {
  if (date in S.hours.overrides) return null;
  const id = S.hours.days?.[date];
  const type = S.hours.types?.find((t) => t.id === id);
  if (!type) return null;
  return type.id === 'off' ? 'Day off' : `${type.name} day`;
}

/** When the day's work ends, in epoch milliseconds. Null for a day without any. */
function workEnds(S: State, date: string): number | null {
  const ends = rangesOn(S.hours, date)
    .filter((r) => !r.strict)
    .map((r) => r.end);
  if (!ends.length) return null;
  return DateTime.fromISO(`${date}T${ends.sort().at(-1)}`, {
    zone: S.settings.zone,
  }).toMillis();
}

/** What is at a set time that day, in time order: "9:30 AM Standup". */
function fixed(S: State, day: Day): string[] {
  const tasks = new Map(S.tasks.map((t) => [t.id, t]));
  return [
    ...S.events
      .filter((e) => on(day)(e) && !e.allDay && e.blocks)
      .map((e) => ({ start: e.start, title: e.title })),
    ...S.blocks.filter(on(day)).flatMap((b) => {
      const t = tasks.get(b.taskId);
      return t?.fixedAt ? [{ start: b.start, title: t.title }] : [];
    }),
  ]
    .sort((a, b) => a.start - b.start)
    .map((e) => `${clock(S, e.start)} ${e.title}`);
}

/** The work planned for a day, what matters most first, each thing once. */
function work(S: State, day: Day): TaskDto[] {
  const tasks = new Map(S.tasks.map((t) => [t.id, t]));
  const found = new Map<string, TaskDto>();
  for (const b of S.blocks.filter(on(day))) {
    const t = tasks.get(b.taskId);
    if (t && !t.fixedAt && b.status === 'planned') found.set(t.id, t);
  }
  return [...found.values()].sort((a, b) => a.priority - b.priority);
}

const several = (items: string[], most: number): string =>
  items.length > most
    ? `${items.slice(0, most).join(', ')} and ${items.length - most} more`
    : list(items);

/** The day ahead, in one notification. Null when there is nothing on it. */
export function morning(S: State): Message | null {
  const day = dayOf(S, S.now);
  const times = fixed(S, day);
  const all = work(S, day);
  const matters = all.slice(0, 3).map((t) => t.title);
  const top = new Set(all.slice(0, 3).map((t) => t.id));
  // Something of your own that would otherwise wait behind the work.
  const due = S.tasks.find(
    (t) =>
      t.status === 'open' &&
      !t.habitId &&
      !top.has(t.id) &&
      t.dueDate !== null &&
      t.dueDate <= day.date
  );
  const people = S.kept.filter(on(day));
  const lines = [
    times.length ? `${several(times, 3)}.` : '',
    matters.length ? `What matters: ${list(matters)}.` : '',
    due ? `Due today: ${due.title}.` : '',
    people.length
      ? `Kept free: ${list(people.map((k) => `${clock(S, k.start)} ${k.name}`))}.`
      : '',
  ].filter(Boolean);
  if (!lines.length) return null;
  const planned = S.blocks
    .filter((b) => on(day)(b) && b.status === 'planned')
    .reduce((sum, b) => sum + (b.end - b.start) / MIN, 0);
  const name = dayName(S, day.date) ?? local(S, S.now).toFormat('cccc');
  return {
    key: `morning:${day.date}`,
    kind: 'Daily',
    title: planned ? `${name}: ${length(planned)} planned` : name,
    body: lines.join('\n'),
    url: '/',
  };
}

/**
 * The end of the day, given how many blocks came off it unmarked: what still needs an answer, and what tomorrow is like.
 */
export function evening(S: State, missed = 0): Message {
  const day = dayOf(S, S.now);
  const next = dayOf(S, day.end + HOUR);
  const tasks = new Map(S.tasks.map((t) => [t.id, t]));
  const isWork = (b: { taskId: string }) => !tasks.get(b.taskId)?.fixedAt;
  const today = S.blocks.filter((b) => on(day)(b) && isWork(b));
  const waiting = S.blocks.filter(
    (b) => isWork(b) && b.status === 'planned' && b.end <= S.now
  );
  const done = today
    .filter((b) => b.status === 'done')
    .reduce((sum, b) => sum + (b.end - b.start) / MIN, 0);
  const firsts = [...S.blocks, ...S.events.filter((e) => !e.allDay && e.blocks)]
    .filter(on(next))
    .map((x) => x.start);
  const name = dayName(S, next.date);
  const tomorrow = [
    name ? name.toLowerCase() : '',
    firsts.length ? `from ${clock(S, Math.min(...firsts))}` : '',
  ].filter(Boolean);
  return {
    key: `evening:${day.date}`,
    kind: 'Daily',
    title: 'Close the day',
    body: [
      // Unmarked work was planned again, but it may well have been done.
      waiting.length + missed
        ? `${plural(waiting.length + missed, 'block')} to confirm.`
        : 'Nothing left to confirm.',
      done ? `${length(done)} done.` : '',
      tomorrow.length
        ? `Tomorrow: ${tomorrow.join(', ')}.`
        : 'Tomorrow is empty.',
    ]
      .filter(Boolean)
      .join(' '),
    url: '/review',
  };
}

/** Sunday: lay out the week. Null when it is laid out already. */
export function week(S: State): Message | null {
  const monday = local(S, S.now).startOf('week').plus({ weeks: 1 });
  const unset = [0, 1, 2, 3, 4].filter((i) => {
    const date = monday.plus({ days: i }).toISODate()!;
    return !(date in S.hours.overrides) && !S.hours.days?.[date];
  }).length;
  const people = S.people.reduce((sum, p) => sum + p.missing[1], 0);
  // Whether the week fits, once its days are set.
  const fit = unset
    ? undefined
    : S.plan.weeks.find((w) => w.start === monday.toISODate());
  const over = fit ? fit.mustMin - fit.openMin : 0;
  if (!unset && !people && over <= 0) return null;
  const todo = [
    unset ? `pick how long ${plural(unset, 'day')} will be` : '',
    people ? `find ${plural(people, 'time')} for people` : '',
    over > 0 ? `take out ${length(over)}: more has to happen than fits` : '',
  ].filter(Boolean);
  const text = todo.join(', then ');
  return {
    key: `week:${monday.toISODate()}`,
    kind: 'Daily',
    title: 'Lay out next week',
    body: `${text[0].toUpperCase()}${text.slice(1)}.${over > 0 ? '' : ' Work fills in around it.'}`,
    url: unset || over > 0 ? '/hours' : '/people',
  };
}

/** Everything that is slipping, what is most pressing first. */
export function alerts(S: State): Message[] {
  const tasks = new Map(S.tasks.map((t) => [t.id, t]));
  const out: Message[] = [];
  const add = (key: string, title: string, body: string, url: string) =>
    out.push({ key, kind: 'Alert', title, body, url });

  for (const k of S.kept) {
    if (!k.clash || k.start <= S.now) continue;
    add(
      `clash:${k.id}:${k.start}`,
      `Your time with ${k.name} is at risk`,
      `"${k.clash}" runs into ${local(S, k.start).toFormat('cccc', { locale: 'en' })} ${clock(S, k.start)}. Move one of them.`,
      '/people'
    );
  }
  for (const id of S.plan.late) {
    const t = tasks.get(id);
    if (!t?.dueDate || t.status !== 'open') continue;
    const left = Math.max(0, t.durationMin - t.doneMin);
    add(
      `late:${id}:${t.dueDate}`,
      `${t.title} won't be done in time`,
      `It is due ${DateTime.fromISO(t.dueDate).toFormat('cccc, LLL d', { locale: 'en' })} and still needs ${length(left)}. Shorten it, or make room.`,
      '/tasks'
    );
  }
  for (const a of S.accounts) {
    if (!a.error || (a.readAt !== null && S.now - a.readAt < SILENT)) continue;
    add(
      // Once a week for as long as it lasts.
      `account:${a.id}:${local(S, S.now).startOf('week').toISODate()}`,
      `${a.address} stopped updating`,
      `Its events are out of date. ${a.error}`,
      '/settings'
    );
  }
  for (const t of S.tasks) {
    if (t.status !== 'open' || t.habitId || t.missedCount < STUCK_AFTER) {
      continue;
    }
    add(
      `stuck:${t.id}`,
      `${t.title} keeps slipping`,
      `It has come off the plan ${t.missedCount} times. Split it, shorten it or let it go.`,
      '/tasks'
    );
  }
  for (const p of S.people) {
    if (!p.overdue || p.dueAt === null) continue;
    const since =
      p.lastAt === null
        ? ''
        : ` Last time was ${Math.round((S.now - p.lastAt) / (7 * DAY))} weeks ago.`;
    add(
      `person:${p.id}:${p.dueAt}`,
      `Time to see ${p.name}`,
      `Nothing is planned.${since} Tap for open evenings.`,
      '/people'
    );
  }
  return out;
}

/** What is due to be sent now. The caller leaves out what was sent before. */
export function due(S: State, missed = 0): Message[] {
  const { morningAt, eveningAt, weekAt } = S.settings;
  const day = dayOf(S, S.now);
  const at = (time: string) =>
    DateTime.fromISO(`${day.date}T${time}`, {
      zone: S.settings.zone,
    }).toMillis();
  const isTime = (when: string | number | null, late: number) => {
    if (when === null) return false;
    const from = typeof when === 'string' ? at(when) : when;
    return S.now >= from && S.now < from + late;
  };
  const out: (Message | null)[] = [];
  if (isTime(morningAt, LATE.morning)) out.push(morning(S));
  const close = eveningAt === 'work' ? workEnds(S, day.date) : eveningAt;
  if (isTime(close, LATE.evening)) out.push(evening(S, missed));
  const sunday = local(S, S.now).weekday === 7;
  if (sunday && isTime(weekAt, LATE.week)) out.push(week(S));

  // Alerts keep out of the night and out of time with people.
  const awake =
    S.now >= at(morningAt ?? '08:00') && local(S, S.now).hour < QUIET_FROM;
  const withSomeone = S.kept.some((k) => k.start <= S.now && k.end > S.now);
  if (S.settings.alerts && awake && !withSomeone) out.push(...alerts(S));
  return out.filter((m): m is Message => m !== null);
}
