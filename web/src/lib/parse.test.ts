import { describe, expect, test } from 'vitest';
import { mayHoldMore, parseTask, type Facts } from './parse';

// Thursday, December 24, 2026, 10:00 AM.
const now = { today: '2026-12-24', minute: 600, blockNames: ['focus', 'home'] };
const read = (text: string): Partial<Facts> => {
  const { tags, blocks, ...f } = parseTask(text, now);
  return {
    ...f,
    ...(tags.length ? { tags } : {}),
    ...(blocks.length ? { blocks } : {}),
  };
};

const cases: [string, Partial<Facts>][] = [
  ['Email 5 people', { title: 'Email 5 people' }],
  ['Quarterly report 4h by fri p1', { title: 'Quarterly report', durationMin: 240, dueDate: '2026-12-25', priority: 1 }],
  // The two the feature was asked for with.
  ['Meet the vet tomorrow at 4:15 for 2 hours', { title: 'Meet the vet', fixedAt: '2026-12-25T16:15', durationMin: 120 }],
  ['Clean the garage any time between this Thursday to next Sunday', { title: 'Clean the garage', startDate: '2026-12-24', dueDate: '2027-01-03' }],
  ['Clean the garage anytime from saturday through tuesday, 3 hours', { title: 'Clean the garage', startDate: '2026-12-26', dueDate: '2026-12-29', durationMin: 180 }],
  // Days
  ['Pay rent on the 1st', { title: 'Pay rent', startDate: '2027-01-01', dueDate: '2027-01-01' }],
  ['Tomorrow call mom', { title: 'call mom', startDate: '2026-12-25', dueDate: '2026-12-25' }],
  ['Plan trip next tue', { title: 'Plan trip', startDate: '2026-12-29', dueDate: '2026-12-29' }],
  ['Taxes by jan 15 3h', { title: 'Taxes', dueDate: '2027-01-15', durationMin: 180 }],
  ['Taxes due January 15th', { title: 'Taxes', dueDate: '2027-01-15' }],
  ['Book flights before monday', { title: 'Book flights', dueDate: '2026-12-27' }],
  ['Read chapter 2 after wed', { title: 'Read chapter 2', startDate: '2026-12-31' }],
  ['Paint the fence this weekend', { title: 'Paint the fence', startDate: '2026-12-26', dueDate: '2026-12-27' }],
  ['Paint the fence sometime next week', { title: 'Paint the fence', startDate: '2026-12-28', dueDate: '2027-01-03' }],
  ['Send invoice by end of week', { title: 'Send invoice', dueDate: '2026-12-25' }],
  ['Renew passport within 2 weeks', { title: 'Renew passport', dueDate: '2027-01-07' }],
  ['Call the bank in 3 days', { title: 'Call the bank', startDate: '2026-12-27', dueDate: '2026-12-27' }],
  ['Submit form by fri 5pm', { title: 'Submit form', dueDate: '2026-12-25' }],
  ['Submit form by 5pm', { title: 'Submit form', dueDate: '2026-12-24' }],
  // Times
  ['Coffee with Ana wed 3pm', { title: 'Coffee with Ana', fixedAt: '2026-12-30T15:00' }],
  ['1:1 with Dana tue 2-2:30pm', { title: '1:1 with Dana', fixedAt: '2026-12-29T14:00', durationMin: 30 }],
  ['Standup 11-1pm fri', { title: 'Standup', fixedAt: '2026-12-25T11:00', durationMin: 120 }],
  ['Workshop tomorrow from 2 to 4', { title: 'Workshop', fixedAt: '2026-12-25T14:00', durationMin: 120 }],
  ['Gym tomorrow morning at 7', { title: 'Gym', fixedAt: '2026-12-25T07:00' }],
  ['Movie tonight at 9', { title: 'Movie', fixedAt: '2026-12-24T21:00' }],
  ['Lunch at noon', { title: 'Lunch', fixedAt: '2026-12-24T12:00' }],
  ['Call dad at 9am', { title: 'Call dad', fixedAt: '2026-12-25T09:00' }], // 9:00 has passed today
  ['Call mom tomorrow evening', { title: 'Call mom (evening)', startDate: '2026-12-25', dueDate: '2026-12-25' }],
  // Lengths
  ['Fix bug 1h30', { title: 'Fix bug', durationMin: 90 }],
  ['Fix bug for an hour and a half', { title: 'Fix bug', durationMin: 90 }],
  ['Fix bug two and a half hours', { title: 'Fix bug', durationMin: 150 }],
  ['Fix bug half an hour', { title: 'Fix bug', durationMin: 30 }],
  ['Fix bug, forty five minutes', { title: 'Fix bug', durationMin: 45 }],
  ['Fix bug 1 hour 20 minutes', { title: 'Fix bug', durationMin: 80 }],
  ['Deep work 2h in one sitting', { title: 'Deep work', durationMin: 120, whole: true }],
  // Everything else
  ['Buy milk, eggs #errands', { title: 'Buy milk, eggs', tags: ['errands'] }],
  ['Write tests in focus time urgent', { title: 'Write tests', blocks: ['focus'], priority: 1 }],
  // As speech comes back from Whisper
  ['Quarterly report, four hours, by Friday, priority one.', { title: 'Quarterly report', durationMin: 240, dueDate: '2026-12-25', priority: 1 }],
  ['Dentist on Tuesday at 3 p.m. for one hour.', { title: 'Dentist', fixedAt: '2026-12-29T15:00', durationMin: 60 }],
  ['Dentist tomorrow at 4.15 for two hours.', { title: 'Dentist', fixedAt: '2026-12-25T16:15', durationMin: 120 }],
  ['Quarterly Report 4 Hours by Friday, Priority 1.', { title: 'Quarterly Report', durationMin: 240, dueDate: '2026-12-25', priority: 1 }],
  ['Call the bank after Monday, high priority, half an hour.', { title: 'Call the bank', startDate: '2026-12-29', priority: 2, durationMin: 30 }],
  ['Umm, remind me to water the plants tomorrow.', { title: 'water the plants', startDate: '2026-12-25', dueDate: '2026-12-25' }],
  // Words that only look like facts stay in the title.
  ['Read Friday report', { title: 'Read Friday report' }],
  ['Watch 2 hour documentary', { title: 'Watch 2 hour documentary' }],
  ['Prep 3pm meeting notes', { title: 'Prep 3pm meeting notes' }],
  ['Buy 2 monitors', { title: 'Buy 2 monitors' }],
  ['Finish by feb 31', { title: 'Finish by feb 31' }],
  ['May 5 checklist for sun damage', { title: 'checklist for sun damage', startDate: '2027-05-05', dueDate: '2027-05-05' }],
];

test.each(cases)('%s', (text, want) => {
  expect(read(text)).toEqual(want);
});

describe('mayHoldMore', () => {
  test('asks when timing words are left over', () => {
    expect(mayHoldMore('Call mom once the kids are in bed')).toBe(true);
    expect(mayHoldMore('Read Friday report')).toBe(true);
  });
  test('does not ask about a plain title', () => {
    expect(mayHoldMore('Email 5 people')).toBe(false);
    expect(mayHoldMore('Call mom (evening)')).toBe(false);
  });
});
