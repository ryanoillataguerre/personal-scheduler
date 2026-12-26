import { describe, expect, test } from 'vitest';
import type { Block, PlanPreview, ReadFacts, State, Task } from '@/types/api';
import { fromFound, landing, mergeFacts, toInput } from './draft';
import type { Facts } from './parse';

const facts = (over: Partial<Facts> = {}): Facts => ({ title: 'write report', tags: [], blocks: [], ...over });
const task = (over: Partial<Task> = {}): Task => ({
  id: 't', title: 'Old', priority: 3, durationMin: 120, doneMin: 0, minChunkMin: 45,
  blocks: ['focus'], tags: ['launch'], notes: 'keep me', status: 'open', missedCount: 0, createdAt: 0,
  completedAt: null, habitId: null, dueDate: '2026-12-30', startDate: null, fixedAt: null, ...over,
});

describe('toInput', () => {
  test('fills in the usual when nothing was said', () => {
    expect(toInput(facts(), {}, null)).toMatchObject({
      title: 'Write report', durationMin: 60, minChunkMin: 60, priority: 2, dueDate: null, fixedAt: null,
    });
    expect(toInput(facts({ durationMin: 180 }), {}, null).minChunkMin).toBe(30);
    expect(toInput(facts({ durationMin: 180, whole: true }), {}, null).minChunkMin).toBe(180);
  });
  test('a chip wins over the line', () => {
    expect(toInput(facts({ priority: 1, dueDate: '2026-12-25' }), { priority: 4, dueDate: null }, null))
      .toMatchObject({ priority: 4, dueDate: null });
  });
  test('changing a task keeps what was not mentioned', () => {
    expect(toInput(facts({ priority: 1 }), {}, task())).toMatchObject({
      priority: 1, durationMin: 120, minChunkMin: 45, blocks: ['focus'], tags: ['launch'], notes: 'keep me', dueDate: '2026-12-30',
    });
  });
  test('saying when anew replaces the old time', () => {
    const event = task({ fixedAt: '2026-12-25T10:00', dueDate: null });
    expect(toInput(facts({ dueDate: '2026-12-28' }), {}, event)).toMatchObject({ fixedAt: null, dueDate: '2026-12-28' });
    expect(toInput(facts({ fixedAt: '2026-12-26T09:00' }), {}, task())).toMatchObject({ fixedAt: '2026-12-26T09:00', dueDate: null });
    expect(toInput(facts(), {}, event).fixedAt).toBe('2026-12-25T10:00');
  });
});

describe('landing', () => {
  const LA = 'America/Los_Angeles';
  const at = (iso: string) => Date.parse(`${iso}:00-08:00`);
  const block = (taskId: string, start: string, end: string): Block => ({ id: taskId + start, taskId, start: at(start), end: at(end), status: 'planned' });
  const none = { at: 0, unscheduled: [], urgent: [], late: [], lastMissed: null, busy: [], weeks: [] };
  const other = task({ id: 'o', title: 'Other' });
  const S = {
    now: at('2026-12-24T08:00'), tasks: [other], blocks: [block('o', '2026-12-24T09:00', '2026-12-24T10:00')],
    plan: none, settings: { zone: LA, horizonDays: 14 },
  } as unknown as State;
  const say = (t: Partial<Task>, blocks: Block[], plan = {}) => {
    const p: PlanPreview = { task: task({ dueDate: null, ...t }), blocks, plan: { ...none, ...plan } };
    const l = landing(S, p, 'en-US');
    return [`${l.text}|${l.detail}`.replace(/\u202f/g, ' '), l.warn];
  };
  test('says when, and what it moves', () => {
    expect(say({}, [block('t', '2026-12-24T09:00', '2026-12-24T10:00'), block('o', '2026-12-24T10:00', '2026-12-24T11:00')]))
      .toEqual(['Today 9:00 AM|moves 1 other', false]);
  });
  test('warns about an event on top of something', () => {
    expect(say({ fixedAt: '2026-12-24T09:30' }, [...S.blocks, block('t', '2026-12-24T09:30', '2026-12-24T10:30')]))
      .toEqual(['Event, Today 9:30 AM to 10:30 AM|overlaps something else', true]);
  });
  test('warns when there is no room or it will be late', () => {
    expect(say({}, S.blocks, { unscheduled: [{ taskId: 't', minutes: 120 }] })).toEqual(['No room in the next 14 days|', true]);
    expect(say({ dueDate: '2026-12-24' }, [...S.blocks, block('t', '2026-12-25T09:00', '2026-12-25T11:00')], { late: ['t'] }))
      .toEqual(['Tomorrow 9:00 AM|not finished by today', true]);
    expect(say({}, [...S.blocks, block('t', '2026-12-24T10:00', '2026-12-24T11:00')], { late: ['o'] }))
      .toEqual(['Today 10:00 AM|makes Other late', true]);
  });
});

describe('mergeFacts', () => {
  const model = (over: Partial<ReadFacts> = {}): ReadFacts => ({
    title: 'Call mom', priority: null, durationMin: null, dueDate: null, startDate: null, fixedAt: null, ...over,
  });
  test('the model fills in what the rules did not find', () => {
    expect(mergeFacts(facts({ priority: 1 }), model({ priority: 3, durationMin: 30, dueDate: '2026-12-28' })))
      .toMatchObject({ title: 'Call mom', priority: 1, durationMin: 30, dueDate: '2026-12-28' });
  });
  test('it cannot move a date the rules are sure of', () => {
    expect(mergeFacts(facts({ dueDate: '2026-12-25' }), model({ dueDate: '2027-01-01', fixedAt: '2026-12-26T09:00' })))
      .toMatchObject({ dueDate: '2026-12-25' });
    expect(mergeFacts(facts({ fixedAt: '2026-12-25T10:00' }), model({ dueDate: '2027-01-01' })).dueDate).toBeUndefined();
  });
  test('it can find the time on a day the rules found', () => {
    const f = mergeFacts(facts({ dueDate: '2026-12-25', startDate: '2026-12-25' }), model({ fixedAt: '2026-12-25T19:00' }));
    expect(f.fixedAt).toBe('2026-12-25T19:00');
    expect(f.dueDate).toBeUndefined();
  });
});

describe('a task found in notes', () => {
  const found = {
    title: 'send the deck',
    priority: null,
    durationMin: null,
    dueDate: '2026-12-28',
    startDate: null,
    fixedAt: null,
    who: 'Sam',
  };
  test('is an ordinary task, with the usual length when none was given', () => {
    expect(fromFound(found, 'work')).toMatchObject({
      title: 'Send the deck',
      durationMin: 60,
      minChunkMin: 60,
      priority: 2,
      dueDate: '2026-12-28',
      tags: ['work'],
    });
  });
  test('is an event when it has a time', () => {
    expect(
      fromFound({ ...found, dueDate: null, fixedAt: '2026-12-28T15:00', durationMin: 30 })
    ).toMatchObject({ fixedAt: '2026-12-28T15:00', dueDate: null, durationMin: 30 });
  });
});
