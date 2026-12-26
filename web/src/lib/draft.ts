// From the line someone types, and the chips under it, to the task to save,
// and what to say about where it lands. Pure functions.
import type { FoundTask, PlanPreview, ReadFacts, State, Task, TaskInput } from '@/types/api';
import { clockTime, dayKey, dur, plural, shortDate, when } from './format';
import { addDays, type Facts } from './parse';

/** What a chip was set to by hand. It wins over what the line says. */
export type Chosen = Partial<
  Pick<TaskInput, 'durationMin' | 'priority' | 'dueDate'>
>;

export const DEFAULT_MIN = 60;
const PIECE_MIN = 30;

const unique = (list: string[]) => [...new Set(list)];

/**
 * What the rules read, filled in with what a model read. The rules win where
 * they found something: they are exact about dates, and a cheap model is not
 * always. The title is the model's, since it is what the rules could not
 * finish taking apart.
 */
export function mergeFacts(rules: Facts, model: ReadFacts): Facts {
  const f: Facts = { ...rules, title: model.title };
  f.durationMin ??= model.durationMin ?? undefined;
  f.priority ??= model.priority ?? undefined;
  if (rules.fixedAt) return f;
  // The rules had the day and the model found the time on it.
  const oneDay = rules.dueDate && rules.dueDate === rules.startDate;
  const nothing = !rules.dueDate && !rules.startDate;
  if (model.fixedAt && (nothing || (oneDay && model.fixedAt.startsWith(rules.dueDate!)))) {
    delete f.dueDate;
    delete f.startDate;
    f.fixedAt = model.fixedAt;
  } else if (nothing) {
    f.dueDate = model.dueDate ?? undefined;
    f.startDate = model.startDate ?? undefined;
  } else {
    if (!f.dueDate && model.dueDate && model.dueDate >= f.startDate!) f.dueDate = model.dueDate;
    if (!f.startDate && model.startDate && model.startDate <= f.dueDate!) f.startDate = model.startDate;
  }
  return f;
}

/** The smallest piece: work of an hour or less stays whole. */
export const pieceFor = (durationMin: number): number =>
  durationMin <= 60 ? durationMin : PIECE_MIN;

/** The task to send, from the line, the chips and the task being changed, if any. */
export function toInput(
  f: Facts,
  chosen: Chosen,
  task: Task | null,
  tag: string | null = null
): TaskInput {
  const durationMin =
    chosen.durationMin ?? f.durationMin ?? task?.durationMin ?? DEFAULT_MIN;
  // Saying when anew replaces all of what was there: "by Friday" on an event
  // makes it a task again.
  const said = Boolean(f.fixedAt || f.dueDate || f.startDate);
  const old = said ? null : task;
  const fixedAt =
    chosen.dueDate !== undefined && !f.fixedAt
      ? null
      : (f.fixedAt ?? old?.fixedAt ?? null);
  const dueDate = chosen.dueDate !== undefined ? chosen.dueDate : (f.dueDate ?? old?.dueDate ?? null);
  let startDate = f.startDate ?? old?.startDate ?? null;
  if (dueDate && startDate && startDate > dueDate) startDate = null;
  return {
    title: f.title.charAt(0).toUpperCase() + f.title.slice(1),
    priority: chosen.priority ?? f.priority ?? task?.priority ?? 2,
    durationMin,
    minChunkMin:
      f.whole || fixedAt
        ? durationMin
        : task && !task.fixedAt && task.durationMin === durationMin
          ? task.minChunkMin
          : pieceFor(durationMin),
    blocks: f.blocks.length ? f.blocks : (task?.blocks ?? []),
    tags: unique([
      ...(task?.tags ?? (tag ? [tag] : [])),
      ...f.tags.map((t) => t.toLowerCase()),
    ]),
    notes: task?.notes ?? '',
    dueDate: fixedAt ? null : dueDate,
    startDate: fixedAt ? null : startDate,
    fixedAt,
  };
}

/** A task found in notes, to save as it is unless something is changed. */
export const fromFound = (f: FoundTask, tag: string | null = null): TaskInput =>
  toInput(
    {
      title: f.title,
      durationMin: f.durationMin ?? undefined,
      priority: f.priority ?? undefined,
      dueDate: f.dueDate ?? undefined,
      startDate: f.startDate ?? undefined,
      fixedAt: f.fixedAt ?? undefined,
      tags: [],
      blocks: [],
    },
    {},
    null,
    tag
  );

/** A date in the fewest words that say which: "today", "tomorrow", "Fri, Dec 25". */
export const dayWord = (date: string, today: string, locale?: string): string =>
  date === today
    ? 'today'
    : date === addDays(today, 1)
      ? 'tomorrow'
      : shortDate(date, locale);

/** The state as it would be with a preview applied, for drawing. */
export const withPreview = (S: State, p: PlanPreview): State => ({
  ...S,
  blocks: p.blocks,
  plan: p.plan,
  tasks: [...S.tasks.filter((t) => t.id !== p.task.id), p.task],
});

/** Where the draft lands, in a line, and whether that is a problem. */
export function landing(
  S: State,
  p: PlanPreview,
  locale?: string
): { text: string; detail: string; warn: boolean } {
  const zone = S.settings.zone;
  const today = dayKey(S.now, zone);
  const t = p.task;
  const mine = p.blocks.filter(
    (b) => b.taskId === t.id && b.status === 'planned'
  );
  const details: string[] = [];
  let text: string;
  let warn = false;

  const left = p.plan.unscheduled.find((u) => u.taskId === t.id)?.minutes ?? 0;
  if (t.fixedAt && !mine.length) {
    text = 'That time has already passed';
    warn = true;
  } else if (t.fixedAt) {
    const [b] = mine;
    text = `Event, ${when(b.start, S.now, zone, locale)} to ${clockTime(b.end, zone, locale)}`;
    const clash = p.plan.busy.some((x) => x.start < b.end && x.end > b.start);
    const other = p.blocks.some(
      (x) =>
        x.taskId !== t.id &&
        x.status === 'planned' &&
        x.start < b.end &&
        x.end > b.start
    );
    if (clash || other) {
      details.push('overlaps something else');
      warn = true;
    }
  } else if (!mine.length) {
    text =
      t.startDate && t.startDate > dayKey(S.now + (S.settings.horizonDays - 1) * 86_400_000, zone)
        ? `Waits until ${shortDate(t.startDate, locale)}`
        : `No room in the next ${S.settings.horizonDays} days`;
    warn = text.startsWith('No room');
  } else {
    text = when(mine[0].start, S.now, zone, locale);
    if (mine.length > 1) {
      details.push(
        `in ${mine.length} pieces, done ${when(mine.at(-1)!.end, S.now, zone, locale)}`
      );
    }
    if (left) {
      details.push(`no room for ${dur(left)} of it`);
      warn = true;
    }
  }
  if (p.plan.late.includes(t.id) && t.dueDate) {
    details.push(`not finished by ${dayWord(t.dueDate, today, locale)}`);
    warn = true;
  }

  // What this does to everything else.
  const starts = (blocks: State['blocks']) => {
    const out = new Map<string, string>();
    for (const b of blocks) {
      if (b.status !== 'planned') continue;
      out.set(b.taskId, `${out.get(b.taskId) ?? ''}${b.start}-${b.end},`);
    }
    return out;
  };
  const was = starts(S.blocks);
  const is = starts(p.blocks);
  const others = S.tasks.filter((x) => x.id !== t.id);
  const moved = others.filter((x) => was.get(x.id) !== is.get(x.id)).length;
  if (moved) details.push(`moves ${plural(moved, 'other')}`);
  const late = others.filter(
    (x) => p.plan.late.includes(x.id) && !S.plan.late.includes(x.id)
  );
  if (late.length) {
    details.push(`makes ${late.length === 1 ? late[0].title : `${late.length} others`} late`);
    warn = true;
  }
  return { text, detail: details.join(', '), warn };
}
