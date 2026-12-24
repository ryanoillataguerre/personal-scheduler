import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eventBody } from '../events.js';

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
  fixedAt: null as string | null,
};

test('a planned block becomes an event with its details and an alert', () => {
  assert.deepEqual(eventBody(block, task, 10), {
    summary: 'Taxes',
    description:
      'Priority 1\n30 of 90 min done\nDue 2026-12-11\nTags: money, paperwork\n\nReceipts are in the drawer',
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

test('a done block is ticked and has no alert; optional lines are left out', () => {
  const plain = { ...task, dueDate: null, tags: [], notes: '' };
  const event = eventBody({ ...block, status: 'Done' }, plain, 10);
  assert.equal(event.summary, '✓ Taxes');
  assert.equal(event.description, 'Priority 1\n30 of 90 min done');
  assert.deepEqual(event.reminders, { useDefault: false, overrides: [] });
  // "No alert" in Settings does the same for planned blocks.
  assert.deepEqual(eventBody(block, plain, null).reminders, {
    useDefault: false,
    overrides: [],
  });
});

test('an event says only what was written on it, and is not ticked when it passes', () => {
  const dentist = {
    ...task,
    dueDate: null,
    tags: [],
    fixedAt: '2026-12-07T09:00',
  };
  const event = eventBody({ ...block, status: 'Done' }, dentist, 10);
  assert.equal(event.summary, 'Taxes');
  assert.equal(event.description, 'Receipts are in the drawer');
});
