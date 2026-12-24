import type { calendar_v3 } from '@googleapis/calendar';
import type { Block, Task } from '@prisma/client';

/** What a block looks like as a Google Calendar event. */
export function eventBody(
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
    | 'fixedAt'
  >,
  reminderMin: number | null
): calendar_v3.Schema$Event {
  // An event has no priority or progress worth saying.
  const lines = task.fixedAt
    ? []
    : [
        `Priority ${task.priority}`,
        `${task.doneMin} of ${task.durationMin} min done`,
      ];
  if (task.dueDate) lines.push(`Due ${task.dueDate}`);
  if (task.tags.length) lines.push(`Tags: ${task.tags.join(', ')}`);
  if (task.notes) lines.push(...(lines.length ? [''] : []), task.notes);
  // An event simply passes. Only work gets a tick.
  const done = block.status === 'Done' && !task.fixedAt;
  return {
    summary: (done ? '✓ ' : '') + task.title,
    description: lines.join('\n'),
    start: { dateTime: block.start.toISOString() },
    end: { dateTime: block.end.toISOString() },
    reminders:
      reminderMin === null || done
        ? { useDefault: false, overrides: [] }
        : {
            useDefault: false,
            overrides: [{ method: 'popup', minutes: reminderMin }],
          },
    extendedProperties: {
      private: { dayloopBlock: block.id, dayloopTask: task.id },
    },
  };
}
