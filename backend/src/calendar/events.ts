import type { Block, Task } from '@prisma/client';
import type { CalendarEvent } from './types.js';

/** What a block says as a calendar event. Each provider lays it out its own way. */
export function toCalendarEvent(
  block: Pick<Block, 'id' | 'start' | 'end' | 'status'>,
  task: Pick<
    Task,
    | 'id'
    | 'title'
    | 'priority'
    | 'doneMin'
    | 'durationMin'
    | 'dueDate'
    | 'tags'
    | 'notes'
  >,
  reminderMin: number | null
): CalendarEvent {
  const lines = [
    `Priority ${task.priority}`,
    `${task.doneMin} of ${task.durationMin} min done`,
  ];
  if (task.dueDate) lines.push(`Due ${task.dueDate}`);
  if (task.tags.length) lines.push(`Tags: ${task.tags.join(', ')}`);
  if (task.notes) lines.push('', task.notes);
  const done = block.status === 'Done';
  return {
    blockId: block.id,
    taskId: task.id,
    title: (done ? '✓ ' : '') + task.title,
    description: lines.join('\n'),
    start: block.start,
    end: block.end,
    reminderMin: done ? null : reminderMin,
  };
}
