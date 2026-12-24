import type { Task } from '@prisma/client';
import { DateTime } from 'luxon';
import { normBlocks } from '../scheduler/scheduler.js';
import { normTags } from '../tags/tags.js';
import { BadRequestError } from '../utils/errors/index.js';
import { asRecord, int } from '../utils/validation.js';
import { TaskInput } from './types.js';

const bad = (message: string): never => {
  throw new BadRequestError(message);
};

/** The minutes in a request to log work done: anything from a minute to a whole day. */
export const parseLogMinutes = (body: unknown): number =>
  int(asRecord(body).minutes, 'Minutes', 1, 1440);

/**
 * Check a task sent by the app. With `existing`, anything the request leaves
 * out keeps its current value.
 */
export function parseTask(
  body: Record<string, unknown>,
  existing?: Task
): TaskInput {
  const title = String(body.title ?? existing?.title ?? '').trim();
  if (!title) bad('Give the task a title.');
  if (title.length > 200) bad('Keep the title under 200 characters.');
  const durationMin = int(
    body.durationMin ?? existing?.durationMin,
    'Length',
    5,
    6000
  );
  const priority = int(
    body.priority ?? existing?.priority ?? 2,
    'Priority',
    1,
    4
  );
  const minChunk = int(
    body.minChunkMin ?? existing?.minChunkMin ?? Math.min(durationMin, 30),
    'Minimum chunk',
    5,
    6000
  );
  const blocks = normBlocks(
    body.blocks === undefined ? existing?.allowedBlocks : body.blocks
  );
  const notes = String(body.notes ?? existing?.notes ?? '').slice(0, 2000);
  const date = (raw: unknown, name: string): string | null => {
    if (raw === null || raw === undefined || raw === '') return null;
    const v = String(raw);
    if (!(/^\d{4}-\d{2}-\d{2}$/.test(v) && DateTime.fromISO(v).isValid)) {
      bad(`The ${name} must be a date like 2026-12-04.`);
    }
    return v;
  };
  const rawFixed =
    body.fixedAt === undefined ? existing?.fixedAt : body.fixedAt;
  const fixedAt = rawFixed ? String(rawFixed) : null;
  if (
    fixedAt &&
    !(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(fixedAt) &&
      DateTime.fromISO(fixedAt).isValid
    )
  ) {
    bad('The time must be a date and time like 2026-12-04T15:30.');
  }
  const dueDate = date(
    body.dueDate === undefined ? existing?.dueDate : body.dueDate,
    'deadline'
  );
  const startDate = date(
    body.startDate === undefined ? existing?.startDate : body.startDate,
    'start date'
  );
  if (!fixedAt && dueDate && startDate && startDate > dueDate) {
    bad('The start date is after the deadline.');
  }
  const tags = normTags(body.tags === undefined ? existing?.tags : body.tags);
  return {
    title,
    priority,
    durationMin,
    // An event is never split, and its time leaves nothing for a deadline to say.
    minChunkMin: fixedAt ? durationMin : Math.min(minChunk, durationMin),
    blocks,
    tags,
    notes,
    dueDate: fixedAt ? null : dueDate,
    startDate: fixedAt ? null : startDate,
    fixedAt,
  };
}
