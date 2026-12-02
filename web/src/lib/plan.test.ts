import { describe, expect, it } from 'vitest';
import {
  busyText,
  daySections,
  rangeName,
  rangeText,
  shortBlock,
} from '@/lib/plan';
import type { Block, Hours } from '@/types/api';

const LA = 'America/Los_Angeles';
const EN = 'en-US';
// Monday 2026-12-07 in Los Angeles (UTC-8).
const DATE = '2026-12-07';
const at = (time: string, date = DATE) => Date.parse(`${date}T${time}:00-08:00`);
const NOW = at('08:00');

const hours: Hours = {
  weekly: {
    '1': [
      { start: '14:00', end: '17:00', name: 'focus', strict: true },
      { start: '09:00', end: '12:00', name: 'morning' },
      { start: '19:00', end: '23:59' },
    ],
    '2': [{ start: '09:00', end: '12:00', name: 'morning' }],
  },
  overrides: { '2026-12-09': [{ start: '10:00', end: '11:00', name: 'errands' }] },
};

const block = (id: string, start: string, o: Partial<Block> = {}): Block => ({
  id,
  taskId: 't1',
  start: at(start),
  end: at(start) + 3_600_000,
  status: 'planned',
  ...o,
});

/** Sections as "name: block ids", which is all these tests look at. */
const shape = (blocks: Block[], date = DATE, now = NOW) =>
  daySections(blocks, hours, date, now, LA).map(
    (s) => `${s.range ? rangeName(s.range) : '-'}: ${s.blocks.map((b) => b.id).join(' ')}`
  );

describe("a day's blocks, held in its hours", () => {
  it('puts each block in the hours it starts in, with the hours in time order', () => {
    expect(shape([block('a', '09:00'), block('b', '11:30'), block('c', '14:00')])).toEqual([
      'morning: a b',
      'focus: c',
      'Open hours: ',
    ]);
  });

  it('keeps blocks outside any hours on their own, in their place in the day', () => {
    const blocks = [
      block('early', '06:30', { status: 'done' }),
      block('early2', '07:00', { status: 'done' }),
      block('a', '09:00'),
      block('lunch', '12:00'),
      block('c', '15:00'),
    ];
    expect(shape(blocks)).toEqual([
      '-: early early2',
      'morning: a',
      '-: lunch',
      'focus: c',
      'Open hours: ',
    ]);
  });

  it("drops today's empty hours once they are over, and keeps what is under way or ahead", () => {
    // 12:00 is the end of the morning: it is over. Focus is still ahead.
    expect(shape([], DATE, at('12:00'))).toEqual(['focus: ', 'Open hours: ']);
    expect(shape([], DATE, at('15:00'))).toEqual(['focus: ', 'Open hours: ']);
    // Hours that are over stay while they hold something, such as a block awaiting an answer.
    expect(shape([block('a', '09:00')], DATE, at('18:00'))).toEqual(['morning: a', 'Open hours: ']);
    // A day gone by shows only what it held.
    expect(shape([block('late', '23:30', { status: 'done' })], DATE, at('00:10', '2026-12-08'))).toEqual([
      'Open hours: late',
    ]);
  });

  it("uses a date's one-off hours in place of its weekday's, and nothing on a day without hours", () => {
    expect(shape([block('a', '10:00', { start: at('10:00', '2026-12-09') })], '2026-12-09')).toEqual([
      'errands: a',
    ]);
    expect(shape([block('a', '10:00', { start: at('10:00', '2026-12-10') })], '2026-12-10')).toEqual([
      '-: a',
    ]);
  });
});

describe("the calendar's busy time, shown in the hours it takes up", () => {
  /** Sections as "name: busy times". */
  const busyIn = (busy: { start: number; end: number }[], date = DATE, now = NOW) =>
    daySections([], hours, date, now, LA, busy).map(
      (s) => `${s.range ? rangeName(s.range) : '-'}: ${s.busy.map((b) => busyText(b, EN)).join(', ')}`
    );

  it('puts busy time in each stretch of hours it overlaps, cut to those hours', () => {
    expect(busyIn([{ start: at('11:00'), end: at('15:00') }, { start: at('16:30'), end: at('17:00') }])).toEqual([
      'morning: 11:00 AM – 12:00 PM',
      'focus: 2:00 PM – 3:00 PM, 4:30 PM – 5:00 PM',
      'Open hours: ',
    ]);
  });

  it('keeps busy time to its own day, and leaves out what is over', () => {
    const overnight = [{ start: at('22:00'), end: at('09:30', '2026-12-08') }];
    expect(busyIn(overnight)).toEqual(['morning: ', 'focus: ', 'Open hours: 10:00 PM – 11:59 PM']);
    expect(busyIn(overnight, '2026-12-08')).toEqual(['morning: 9:00 AM – 9:30 AM']);
    // Ends at midnight: nothing of it is on the next day.
    expect(busyIn([{ start: at('20:00'), end: at('00:00', '2026-12-08') }], '2026-12-08')).toEqual(['morning: ']);
    // 10:30 on the day: the first is over, the second is under way.
    const two = [{ start: at('09:00'), end: at('10:00') }, { start: at('10:15'), end: at('11:00') }];
    expect(busyIn(two, DATE, at('10:30'))[0]).toBe('morning: 10:15 AM – 11:00 AM');
  });
});

describe('what a stretch of hours is called', () => {
  it('goes by its name, or "Open hours" without one', () => {
    expect(rangeName({ start: '09:00', end: '12:00', name: 'focus' })).toBe('focus');
    expect(rangeName({ start: '09:00', end: '12:00', name: null })).toBe('Open hours');
  });

  it('says when it runs, to midnight when it runs to the end of the day', () => {
    expect(rangeText({ start: '09:00', end: '12:30' }, EN)).toBe('9:00 AM – 12:30 PM');
    expect(rangeText({ start: '19:00', end: '23:59' }, EN)).toBe('7:00 PM – midnight');
  });
});

describe('a block too short for two lines', () => {
  it('is one under 45 minutes', () => {
    expect([5, 30, 40, 44].map(shortBlock)).toEqual([true, true, true, true]);
    expect([45, 60, 210].map(shortBlock)).toEqual([false, false, false]);
  });
});
