import { describe, expect, it } from 'vitest';
import { finishesTask, laterChoices, partAmounts } from '@/lib/mark';

const LA = 'America/Los_Angeles';
// Monday 2026-12-07, 08:00 in Los Angeles.
const NOW = Date.parse('2026-12-07T16:00:00Z');
const HOUR = 3_600_000;
const block = (minutes: number) => ({ start: NOW, end: NOW + minutes * 60000 });

describe('asking before a block finishes its task', () => {
  it('asks when the block uses up what is left of a task', () => {
    const task = { habitId: null, durationMin: 120, doneMin: 60 };
    expect(finishesTask(block(60), task)).toBe(true);
    expect(finishesTask(block(90), task)).toBe(true);
    expect(finishesTask(block(45), task)).toBe(false);
  });

  it('never asks for a habit, which has no length to run out', () => {
    expect(
      finishesTask(block(60), { habitId: 'h1', durationMin: 30, doneMin: 0 })
    ).toBe(false);
  });
});

describe('doing part of a block', () => {
  it('offers only amounts shorter than the block', () => {
    expect(partAmounts(block(60))).toEqual([15, 30, 45]);
    expect(partAmounts(block(200))).toEqual([15, 30, 45, 60, 90, 120]);
    expect(partAmounts(block(15))).toEqual([]);
  });
});

describe('putting a block off', () => {
  it('lets a task wait for tomorrow or any later day', () => {
    expect(laterChoices(null, NOW, LA)).toEqual({
      tomorrow: '2026-12-08',
      pickFrom: '2026-12-08',
    });
  });

  it('keeps a daily habit inside its day', () => {
    expect(laterChoices({ kind: 'daily' }, NOW, LA)).toEqual({
      tomorrow: null,
      pickFrom: null,
    });
  });

  it('lets a weekly habit wait for tomorrow, but not past Sunday', () => {
    for (const kind of ['days', 'hours'] as const) {
      expect(laterChoices({ kind }, NOW, LA)).toEqual({
        tomorrow: '2026-12-08',
        pickFrom: null,
      });
      // Sunday 2026-12-13: tomorrow is next week.
      expect(laterChoices({ kind }, NOW + 6 * 24 * HOUR, LA)).toEqual({
        tomorrow: null,
        pickFrom: null,
      });
    }
  });
});
