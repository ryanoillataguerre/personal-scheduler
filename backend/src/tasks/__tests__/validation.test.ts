import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLogMinutes, parseTask } from '../validation.js';

test('a new task gets sensible defaults and tidy lists', () => {
  const t = parseTask({
    title: '  Taxes ',
    durationMin: 20,
    blocks: ['Focus', ' focus', 'home'],
    tags: ['#Money', 'money'],
  });
  assert.deepEqual(t, {
    title: 'Taxes',
    priority: 2,
    durationMin: 20,
    minChunkMin: 20, // never longer than the task itself
    blocks: ['focus', 'home'],
    tags: ['money'],
    notes: '',
    dueDate: null,
    startDate: null,
    fixedAt: null,
  });
});

test('task validation says what is wrong', () => {
  const ok = { title: 'x', durationMin: 60 };
  assert.throws(() => parseTask({ durationMin: 60 }), /Give the task a title/);
  assert.throws(
    () => parseTask({ title: 'x' }),
    /Length must be a whole number/
  );
  assert.throws(() => parseTask({ ...ok, priority: 9 }), /Priority/);
  assert.throws(
    () => parseTask({ ...ok, dueDate: '12/04/2026' }),
    /deadline must be a date like/
  );
  assert.throws(
    () => parseTask({ ...ok, startDate: '2026-02-30' }),
    /start date must be a date like/
  );
  assert.throws(
    () => parseTask({ ...ok, startDate: '2026-12-05', dueDate: '2026-12-04' }),
    /start date is after the deadline/
  );
});

test('an empty date clears it', () => {
  const t = parseTask({
    title: 'x',
    durationMin: 60,
    dueDate: '',
    startDate: null,
  });
  assert.deepEqual([t.dueDate, t.startDate], [null, null]);
});

test('logged time is a whole number of minutes, up to a day', () => {
  assert.equal(parseLogMinutes({ minutes: 45 }), 45);
  assert.equal(parseLogMinutes({ minutes: '120' }), 120);
  for (const body of [
    {},
    null,
    { minutes: 0 },
    { minutes: 12.5 },
    { minutes: 1441 },
  ]) {
    assert.throws(
      () => parseLogMinutes(body),
      /Minutes must be a whole number/
    );
  }
});

test('a set time makes an event: whole, and with no deadline', () => {
  const t = parseTask({
    title: 'Dentist',
    durationMin: 120,
    minChunkMin: 30,
    dueDate: '2026-12-01',
    startDate: '2026-12-09',
    fixedAt: '2026-12-07T16:15',
  });
  assert.equal(t.fixedAt, '2026-12-07T16:15');
  assert.equal(t.minChunkMin, 120);
  assert.equal(t.dueDate, null);
  assert.equal(t.startDate, null);
  for (const fixedAt of ['tomorrow', '2026-12-07', '2026-02-31T10:00']) {
    assert.throws(() => parseTask({ title: 'x', durationMin: 30, fixedAt }));
  }
});
