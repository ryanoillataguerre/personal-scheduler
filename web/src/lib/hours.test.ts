import { describe, expect, it } from 'vitest';
import {
  freeAtStart,
  freeChoices,
  nextRange,
  withEnd,
  withFree,
  withName,
  withStart,
} from '@/lib/hours';

describe('editing hours', () => {
  it('adds a first range for the morning, and later ones after the last', () => {
    expect(nextRange([])).toEqual({ start: '09:00', end: '12:00', name: null, strict: false });
    expect(nextRange([{ start: '09:00', end: '12:30' }])).toMatchObject({
      start: '12:30',
      end: '15:30',
    });
    // Late in the day there are not three hours left: it stops at midnight.
    expect(nextRange([{ start: '18:00', end: '21:30' }])).toMatchObject({
      start: '21:30',
      end: '23:59',
    });
  });

  it('keeps a range the right way round when its start moves past its end', () => {
    const r = { start: '09:00', end: '10:00', name: 'focus', strict: true };
    expect(withStart(r, '09:30')).toEqual({ ...r, start: '09:30' });
    expect(withStart(r, '10:00')).toEqual({ ...r, start: '10:00', end: '11:00' });
    expect(withStart(r, '23:30')).toEqual({ ...r, start: '23:30', end: '23:59' });
  });

  it('tidies a name, and drops "reserved" when the name is cleared', () => {
    const r = { start: '09:00', end: '10:00', name: 'focus', strict: true };
    expect(withName(r, '  Deep, Work ')).toEqual({ ...r, name: 'deep  work' });
    expect(withName(r, '   ')).toEqual({ ...r, name: null, strict: false });
  });

  it('keeps free time on a range, never more than the range has', () => {
    const r = { start: '08:00', end: '12:00', name: 'morning' };
    expect(withFree(r, 90)).toEqual({ ...r, freeMin: 90 });
    expect(withFree(r, 600)).toEqual({ ...r, freeMin: 240 });
    // None is no setting at all, not a zero.
    expect(withFree({ ...r, freeMin: 90 }, 0)).toEqual(r);
    // Shortening the range brings the free time down with it.
    expect(withEnd({ ...r, freeMin: 180 }, '10:00')).toEqual({ ...r, end: '10:00', freeMin: 120 });
    expect(withStart({ ...r, freeMin: 180 }, '11:00')).toEqual({ ...r, start: '11:00', freeMin: 60 });
  });

  it('keeps the free time at the start of a morning range and the end of a later one', () => {
    expect(freeAtStart({ start: '08:00', end: '12:00' })).toBe(true);
    expect(freeAtStart({ start: '09:00', end: '13:00' })).toBe(true);
    expect(freeAtStart({ start: '10:00', end: '14:00' })).toBe(false);
    expect(freeAtStart({ start: '19:00', end: '23:59' })).toBe(false);
  });

  it('offers the usual amounts that fit the range, and the one it has', () => {
    expect(freeChoices({ start: '09:00', end: '10:30' })).toEqual([15, 30, 45, 60, 90]);
    expect(freeChoices({ start: '09:00', end: '10:00', freeMin: 50 })).toEqual([15, 30, 45, 50, 60]);
  });
});
