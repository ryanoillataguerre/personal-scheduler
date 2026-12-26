import type { Habit } from '@prisma/client';
import { normBlocks } from '../scheduler/scheduler.js';
import { normTags } from '../tags/tags.js';
import { BadRequestError } from '../utils/errors/index.js';
import { int } from '../utils/validation.js';
import { HabitInput, HabitKindDto } from './types.js';

const bad = (message: string): never => {
  throw new BadRequestError(message);
};

/**
 * Check a habit sent by the app. With `existing`, anything the request leaves
 * out keeps its current value.
 */
export function parseHabit(
  body: Record<string, unknown>,
  existing?: Habit
): HabitInput {
  const title = String(body.title ?? existing?.title ?? '').trim();
  if (!title) bad('Give the habit a name.');
  if (title.length > 200) bad('Keep the name under 200 characters.');
  const existingKind = existing?.kind.toLowerCase();
  const kind = String(body.kind ?? existingKind ?? '') as HabitKindDto;
  if (!['daily', 'days', 'hours'].includes(kind)) {
    bad('Choose how the habit repeats.');
  }
  if (existing && kind !== existingKind) {
    bad("How a habit repeats can't be changed. Delete it and add a new one.");
  }
  const priority = int(
    body.priority ?? existing?.priority ?? 2,
    'Priority',
    1,
    4
  );
  const sessionMin = int(
    body.sessionMin ?? existing?.sessionMin ?? 30,
    'Time each day',
    5,
    720
  );
  const daysPerWeek = int(
    body.daysPerWeek ?? existing?.daysPerWeek ?? 3,
    'Days a week',
    1,
    7
  );
  const weeklyMin = int(
    body.weeklyMin ?? existing?.weeklyMin ?? 300,
    'Weekly total',
    5,
    6000
  );
  const minChunkMin = Math.min(
    weeklyMin,
    int(
      body.minChunkMin ?? existing?.minChunkMin ?? 30,
      'Smallest piece',
      5,
      720
    )
  );
  const rawMax =
    body.maxPerDayMin === undefined
      ? existing?.maxPerDayMin
      : body.maxPerDayMin;
  const maxPerDayMin =
    rawMax === null || rawMax === undefined || rawMax === ''
      ? null
      : int(rawMax, 'Most in one day', 5, 1440);
  // Days and a time of day it is kept to.
  const rawDays = body.days === undefined ? (existing?.days ?? []) : body.days;
  if (!Array.isArray(rawDays)) bad('Days must be a list of weekdays.');
  const days = [
    ...new Set((rawDays as unknown[]).map((d) => int(d, 'Day', 1, 7))),
  ].sort();
  const dayCount = days.length || 7;
  const clock = (v: unknown, fallback: string | null | undefined) => {
    const raw = v === undefined ? fallback : v;
    if (raw === null || raw === undefined || raw === '') return null;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(raw))) {
      bad('Times must look like 17:15.');
    }
    return String(raw);
  };
  const timeFrom = clock(body.timeFrom, existing?.timeFrom);
  const timeTo = clock(body.timeTo, existing?.timeTo);
  if ((timeFrom === null) !== (timeTo === null)) {
    bad('Set both a start and an end time, or neither.');
  }
  let windowMin = Infinity;
  if (timeFrom && timeTo) {
    const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
    windowMin = mins(timeTo) - mins(timeFrom);
    if (windowMin <= 0) bad('The end time must be after the start time.');
  }

  if (kind === 'hours') {
    if (maxPerDayMin !== null && maxPerDayMin < minChunkMin) {
      bad("Most in one day can't be less than the smallest piece.");
    }
    if (windowMin < minChunkMin) {
      bad('That time window is shorter than the smallest piece.');
    }
    const perDay = Math.min(maxPerDayMin ?? Infinity, windowMin);
    if (perDay * dayCount < weeklyMin) {
      bad(
        "Those days and limits can't reach the weekly total. Add days, widen the time, or lower the total."
      );
    }
  } else {
    if (windowMin < sessionMin) {
      bad('That time window is shorter than one sitting.');
    }
    if (kind === 'days' && dayCount < daysPerWeek) {
      bad(`Pick at least ${daysPerWeek} days, or lower the days a week.`);
    }
  }
  // A set time replaces named blocks: the habit goes exactly then.
  const blocks = timeFrom
    ? []
    : normBlocks(
        body.blocks === undefined ? existing?.allowedBlocks : body.blocks
      );
  const tags = normTags(body.tags === undefined ? existing?.tags : body.tags);
  const notes = String(body.notes ?? existing?.notes ?? '').slice(0, 2000);
  return {
    title,
    kind,
    priority,
    sessionMin,
    daysPerWeek,
    weeklyMin,
    minChunkMin,
    maxPerDayMin,
    blocks,
    tags,
    notes,
    days,
    timeFrom,
    timeTo,
  };
}
