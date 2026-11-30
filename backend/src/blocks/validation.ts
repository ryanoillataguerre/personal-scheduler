import { DateTime } from 'luxon';
import { BadRequestError } from '../utils/errors/index.js';
import { asRecord, int } from '../utils/validation.js';

/** What can be said along with Done. */
export interface DoneInput {
  /** Only this much of the block was done. Left out: all of it. */
  minutes?: number;
  /** The task turned out longer: this much is still to do after this block. */
  moreMin?: number;
}

/** What can be said along with Not now. */
export interface SkipInput {
  /** Hold the task until this day, "YYYY-MM-DD". Left out: later today. */
  until?: string;
}

export function parseDone(body: unknown): DoneInput {
  const b = asRecord(body);
  const out: DoneInput = {};
  if (b.minutes !== undefined && b.minutes !== null) {
    out.minutes = int(b.minutes, 'Minutes', 1, 1440);
  }
  if (b.moreMin !== undefined && b.moreMin !== null) {
    out.moreMin = int(b.moreMin, 'More time', 5, 1440);
  }
  return out;
}

export function parseSkip(body: unknown): SkipInput {
  const raw = asRecord(body).until;
  if (raw === undefined || raw === null || raw === '') return {};
  const until = String(raw);
  if (!(/^\d{4}-\d{2}-\d{2}$/.test(until) && DateTime.fromISO(until).isValid)) {
    throw new BadRequestError('The day must be a date like 2026-12-04.');
  }
  return { until };
}
