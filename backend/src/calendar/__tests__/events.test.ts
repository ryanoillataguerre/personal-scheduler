import { test } from 'node:test';
import assert from 'node:assert/strict';
import { googleEvent } from '../../google/calendar.js';
import { outlookEvent } from '../../microsoft/calendar.js';
import { toCalendarEvent } from '../events.js';

const block = {
  id: 'block-1',
  start: new Date('2026-12-07T17:00:00Z'),
  end: new Date('2026-12-07T18:00:00Z'),
  status: 'Planned' as const,
};
const task = {
  id: 'task-1',
  title: 'Taxes',
  priority: 1,
  doneMin: 30,
  durationMin: 90,
  dueDate: '2026-12-11',
  tags: ['money', 'paperwork'],
  notes: 'Receipts are in the drawer',
};
const DESCRIPTION =
  'Priority 1\n30 of 90 min done\nDue 2026-12-11\nTags: money, paperwork\n\nReceipts are in the drawer';

test('a planned block becomes a Google event with its details and an alert', () => {
  assert.deepEqual(googleEvent(toCalendarEvent(block, task, 10)), {
    summary: 'Taxes',
    description: DESCRIPTION,
    start: { dateTime: '2026-12-07T17:00:00.000Z' },
    end: { dateTime: '2026-12-07T18:00:00.000Z' },
    reminders: {
      useDefault: false,
      overrides: [{ method: 'popup', minutes: 10 }],
    },
    extendedProperties: {
      private: { dayloopBlock: 'block-1', dayloopTask: 'task-1' },
    },
  });
});

test('the same block becomes an Outlook event, its times in UTC', () => {
  assert.deepEqual(outlookEvent(toCalendarEvent(block, task, 10)), {
    subject: 'Taxes',
    body: { contentType: 'text', content: DESCRIPTION },
    start: { dateTime: '2026-12-07T17:00:00', timeZone: 'UTC' },
    end: { dateTime: '2026-12-07T18:00:00', timeZone: 'UTC' },
    isReminderOn: true,
    reminderMinutesBeforeStart: 10,
  });
});

test('a done block is ticked and has no alert; optional lines are left out', () => {
  const plain = { ...task, dueDate: null, tags: [], notes: '' };
  const done = toCalendarEvent({ ...block, status: 'Done' }, plain, 10);
  assert.equal(done.title, '✓ Taxes');
  assert.equal(done.description, 'Priority 1\n30 of 90 min done');
  assert.equal(done.reminderMin, null);
  assert.deepEqual(googleEvent(done).reminders, {
    useDefault: false,
    overrides: [],
  });
  assert.equal(outlookEvent(done).isReminderOn, false);
  // "No alert" in Settings does the same for planned blocks.
  const quiet = toCalendarEvent(block, plain, null);
  assert.deepEqual(googleEvent(quiet).reminders, {
    useDefault: false,
    overrides: [],
  });
  assert.equal(outlookEvent(quiet).isReminderOn, false);
});
