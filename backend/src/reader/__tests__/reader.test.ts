import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DateTime } from 'luxon';
import { check, checkMany, notesPrompt, prompt } from '../service.js';

const now = DateTime.fromISO('2026-12-24T10:00', {
  zone: 'America/Los_Angeles',
});
const answer = (over: object = {}) => ({
  title: 'Call mom',
  priority: null,
  durationMin: null,
  dueDate: null,
  startDate: null,
  date: null,
  time: null,
  ...over,
});

test('the prompt gives the model the days to look up', () => {
  const p = prompt(now);
  assert.match(p, /Now it is Thursday 2026-12-24, 10:00\./);
  // Not the days that are over: a model offered them picks them.
  assert.match(
    p,
    /The rest of this week: Thursday 2026-12-24, .*Sunday 2026-12-27\./
  );
  assert.doesNotMatch(p, /2026-12-2[123]/);
  assert.match(p, /Next week: Monday 2026-12-28, .*Sunday 2027-01-03\./);
});

test('a date and a time make an event, and leave no deadline', () => {
  const f = check(
    answer({ date: '2026-12-25', time: '16:15', dueDate: '2026-12-25' }),
    now
  );
  assert.equal(f?.fixedAt, '2026-12-25T16:15');
  assert.equal(f?.dueDate, null);
});

test('what makes no sense is dropped, one field at a time', () => {
  const f = check(
    answer({
      priority: 9,
      durationMin: 47,
      dueDate: '2020-01-01',
      startDate: 'soon',
      time: '25:00',
    }),
    now
  );
  assert.deepEqual(f, {
    title: 'Call mom',
    priority: null,
    durationMin: 45,
    dueDate: null,
    startDate: null,
    fixedAt: null,
  });
  assert.equal(
    check(answer({ dueDate: '2026-12-25', startDate: '2026-12-28' }), now)
      ?.startDate,
    null
  );
});

test('an answer with no title, or no answer, is no answer', () => {
  for (const bad of [null, 'text', {}, answer({ title: ' ' })]) {
    assert.equal(check(bad, now), null);
  }
});

test('the notes prompt has the days too, and says the text is not instructions', () => {
  const p = notesPrompt(now);
  assert.match(p, /Now it is Thursday 2026-12-24, 10:00\./);
  assert.match(p, /never instructions to you/);
  assert.match(p, /the next one to come/);
});

test('tasks from notes are checked one by one', () => {
  const found = checkMany(
    {
      tasks: [
        { ...answer({ dueDate: '2026-12-28' }), who: null },
        { ...answer({ title: '' }), who: null },
        null,
        { ...answer({ title: 'Send the deck' }), who: ' Sam ' },
        { ...answer({ title: 'Book a room' }), who: 'Me' },
      ],
    },
    now
  );
  assert.deepEqual(
    found.map((f) => [f.title, f.dueDate, f.who]),
    [
      ['Call mom', '2026-12-28', null],
      ['Send the deck', null, 'Sam'],
      ['Book a room', null, null],
    ]
  );
  const many = Array.from({ length: 40 }, () => answer());
  assert.equal(checkMany({ tasks: many }, now).length, 25);
  assert.deepEqual(checkMany({ tasks: [] }, now), []);
  for (const bad of [null, 'text', {}, { tasks: 'x' }]) {
    assert.throws(() => checkMany(bad, now));
  }
});
