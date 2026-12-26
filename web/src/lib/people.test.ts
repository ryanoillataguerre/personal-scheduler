import { describe, expect, test } from 'vitest';
import type { Person } from '@/types/api';
import { rhythmText, standingText } from './people';

const LA = 'America/Los_Angeles';
const at = (iso: string) => Date.parse(`${iso}:00-08:00`);
const NOW = at('2027-01-13T09:00'); // a Wednesday
const person = (over: Partial<Person>): Person => ({
  id: 'p', name: 'Sam', times: 1, weeks: 1, sessionMin: 120,
  lastAt: null, nextAt: null, missing: [0, 0], dueAt: null, overdue: false,
  ...over,
});
const say = (over: Partial<Person>) => standingText(person(over), NOW, LA, 'en-US');

describe('people', () => {
  test('rhythms read as people say them', () => {
    expect(rhythmText({ times: 3, weeks: 1 })).toBe('3 times a week');
    expect(rhythmText({ times: 1, weeks: 1 })).toBe('Once a week');
    expect(rhythmText({ times: 1, weeks: 3 })).toBe('Every 3 weeks');
  });
  test('a week that is short of times says so', () => {
    expect(say({ times: 3, missing: [2, 3], nextAt: at('2027-01-14T19:30') })).toEqual({
      text: '2 times left to plan this week. Next Tomorrow 7:30 PM', warn: true,
    });
    expect(say({}).warn).toBe(false);
  });
  test('someone every few weeks is only a warning once overdue and unplanned', () => {
    expect(say({ weeks: 3, lastAt: at('2026-12-20T18:00'), dueAt: at('2027-01-10T18:00'), overdue: true })).toEqual({
      text: 'Last on Sun, Dec 20. Was due Sun, Jan 10, and nothing is planned', warn: true,
    });
    expect(say({ weeks: 3, dueAt: at('2027-02-01T18:00') })).toEqual({
      text: 'Due by Mon, Feb 1', warn: false,
    });
    expect(say({ weeks: 3, nextAt: at('2027-01-16T14:00'), dueAt: at('2027-01-10T18:00') }).warn).toBe(false);
  });
});
