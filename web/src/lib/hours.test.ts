import { describe, expect, it } from 'vitest';
import { nextRange, withName, withStart } from '@/lib/hours';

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
});
