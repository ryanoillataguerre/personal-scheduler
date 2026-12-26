import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DateTime } from 'luxon';
import { eventsIn } from '../ical.js';

const ZONE = 'America/Los_Angeles';
const at = (iso: string, zone = ZONE) =>
  DateTime.fromISO(iso, { zone }).toMillis();
const FROM = at('2027-03-08T00:00');
const TO = at('2027-03-22T00:00');

const ics = (...events: string[][]) =>
  [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//test//EN',
    ...events.flatMap((e) => ['BEGIN:VEVENT', 'UID:one', ...e, 'END:VEVENT']),
    'END:VCALENDAR',
  ].join('\r\n');
const read = (text: string, mine: string[] = []) =>
  eventsIn(text, FROM, TO, ZONE, mine).map((e) => [
    e.title,
    DateTime.fromMillis(e.start, { zone: ZONE }).toFormat('MM-dd HH:mm'),
    (e.end - e.start) / 60_000,
  ]);

test('a weekly event keeps its clock time across the change to summer time', () => {
  // Clocks go forward on March 14, 2027.
  const text = ics([
    'SUMMARY:Climbing',
    `DTSTART;TZID=${ZONE}:20260105T183000`,
    `DTEND;TZID=${ZONE}:20260105T200000`,
    'RRULE:FREQ=WEEKLY;BYDAY=MO',
  ]);
  assert.deepEqual(read(text), [
    ['Climbing', '03-08 18:30', 90],
    ['Climbing', '03-15 18:30', 90],
  ]);
});

test('one repeat moved, one dropped and one cancelled', () => {
  const base = [
    'SUMMARY:Call',
    `DTSTART;TZID=${ZONE}:20270301T090000`,
    `DTEND;TZID=${ZONE}:20270301T093000`,
  ];
  const text = ics(
    [
      ...base,
      'RRULE:FREQ=DAILY;UNTIL=20270313T000000Z',
      `EXDATE;TZID=${ZONE}:20270309T090000`,
    ],
    [
      'SUMMARY:Call, later',
      `RECURRENCE-ID;TZID=${ZONE}:20270310T090000`,
      `DTSTART;TZID=${ZONE}:20270310T150000`,
      `DTEND;TZID=${ZONE}:20270310T160000`,
    ],
    [
      'SUMMARY:Call',
      'STATUS:CANCELLED',
      `RECURRENCE-ID;TZID=${ZONE}:20270311T090000`,
      `DTSTART;TZID=${ZONE}:20270311T090000`,
      `DTEND;TZID=${ZONE}:20270311T093000`,
    ]
  );
  assert.deepEqual(read(text), [
    ['Call', '03-08 09:00', 30],
    ['Call', '03-12 09:00', 30],
    ['Call, later', '03-10 15:00', 60],
  ]);
});

test('a repeat from outside the time asked for, moved into it, is there', () => {
  const text = ics(
    [
      'SUMMARY:Dinner',
      `DTSTART;TZID=${ZONE}:20270301T190000`,
      'DURATION:PT2H',
      'RRULE:FREQ=MONTHLY',
    ],
    [
      'SUMMARY:Dinner',
      `RECURRENCE-ID;TZID=${ZONE}:20270401T190000`,
      `DTSTART;TZID=${ZONE}:20270320T190000`,
      'DURATION:PT2H',
    ]
  );
  assert.deepEqual(read(text), [['Dinner', '03-20 19:00', 120]]);
});

test('all-day events are the days where the user is', () => {
  const [e] = eventsIn(
    ics([
      'SUMMARY:Trip',
      'DTSTART;VALUE=DATE:20270312',
      'DTEND;VALUE=DATE:20270315',
      'TRANSP:TRANSPARENT',
    ]),
    FROM,
    TO,
    ZONE
  );
  assert.equal(e.allDay, true);
  assert.equal(e.busy, false);
  assert.equal(e.start, at('2027-03-12T00:00'));
  assert.equal(e.end, at('2027-03-15T00:00'));
});

test('times in UTC, in another zone, with no zone, and in a zone only the file knows', () => {
  const one = (start: string) =>
    read(ics(['SUMMARY:x', start, 'DURATION:PT1H']))[0][1];
  assert.equal(one('DTSTART:20270309T180000Z'), '03-09 10:00');
  assert.equal(
    one('DTSTART;TZID=America/New_York:20270309T130000'),
    '03-09 10:00'
  );
  assert.equal(one('DTSTART:20270309T100000'), '03-09 10:00');
  const outlook = ics([
    'SUMMARY:x',
    'DTSTART;TZID=Eastern Standard Time:20270309T130000',
    'DURATION:PT1H',
  ]).replace(
    'BEGIN:VEVENT',
    [
      'BEGIN:VTIMEZONE',
      'TZID:Eastern Standard Time',
      'BEGIN:STANDARD',
      'DTSTART:16010101T020000',
      'TZOFFSETFROM:-0400',
      'TZOFFSETTO:-0500',
      'RRULE:FREQ=YEARLY;BYDAY=1SU;BYMONTH=11',
      'END:STANDARD',
      'BEGIN:DAYLIGHT',
      'DTSTART:16010101T020000',
      'TZOFFSETFROM:-0500',
      'TZOFFSETTO:-0400',
      'RRULE:FREQ=YEARLY;BYDAY=2SU;BYMONTH=3',
      'END:DAYLIGHT',
      'END:VTIMEZONE',
      'BEGIN:VEVENT',
    ].join('\r\n')
  );
  assert.equal(read(outlook)[0][1], '03-09 10:00');
});

test('a flight ends on the clock where it lands', () => {
  const text = ics([
    'SUMMARY:Flight',
    `DTSTART;TZID=${ZONE}:20270309T080000`,
    'DTEND;TZID=America/New_York:20270309T163000',
  ]);
  assert.deepEqual(read(text), [['Flight', '03-09 08:00', 330]]);
});

test('an invitation I declined is left out, and one a guest declined is not', () => {
  const text = ics([
    'SUMMARY:Party',
    'DTSTART:20270310T200000Z',
    'DURATION:PT1H',
    'ATTENDEE;PARTSTAT=DECLINED:mailto:Me@example.com',
  ]);
  assert.equal(read(text, ['me@example.com']).length, 0);
  assert.equal(read(text, ['other@example.com']).length, 1);
});
