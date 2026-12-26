import { Task } from '@prisma/client';

/** Times a task comes off the plan before it is worth asking what to do about it. */
export const STUCK_AFTER = 3;

/** What the app may set on a task, once checked. */
export interface TaskInput {
  title: string;
  /** 1 is most important, 4 is least. */
  priority: number;
  durationMin: number;
  /** Smallest piece the task may be split into. */
  minChunkMin: number;
  /** Named blocks of hours it may go in. Empty for any. */
  blocks: string[];
  /** Labels for organizing and filtering. No effect on scheduling. */
  tags: string[];
  notes: string;
  /** "YYYY-MM-DD": due by the end of that day. Null for no deadline. */
  dueDate: string | null;
  /** "YYYY-MM-DD": the first day it may be planned on. Null to plan it as soon as it fits. */
  startDate: string | null;
  /** "YYYY-MM-DDTHH:MM" on the user's clock: an event, which stays at that time. Null for a task. */
  fixedAt: string | null;
}

/**
 * A task as the API returns it. Instants are epoch milliseconds and the
 * status is lower case, as the app has always received them.
 */
export interface TaskDto {
  id: string;
  title: string;
  priority: number;
  durationMin: number;
  doneMin: number;
  minChunkMin: number;
  /** The API's name for Task.allowedBlocks. */
  blocks: string[];
  tags: string[];
  notes: string;
  status: 'open' | 'done' | 'lapsed';
  missedCount: number;
  createdAt: number;
  completedAt: number | null;
  habitId: string | null;
  dueDate: string | null;
  startDate: string | null;
  fixedAt: string | null;
}

export const toTaskDto = (t: Task): TaskDto => ({
  id: t.id,
  title: t.title,
  priority: t.priority,
  durationMin: t.durationMin,
  doneMin: t.doneMin,
  minChunkMin: t.minChunkMin,
  blocks: t.allowedBlocks,
  tags: t.tags,
  notes: t.notes,
  status: t.status.toLowerCase() as TaskDto['status'],
  missedCount: t.missedCount,
  createdAt: t.createdAt.getTime(),
  completedAt: t.completedAt?.getTime() ?? null,
  habitId: t.habitId,
  dueDate: t.dueDate,
  startDate: t.startDate,
  fixedAt: t.fixedAt,
});
