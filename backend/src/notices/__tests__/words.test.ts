import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DateTime } from 'luxon';
import { DEFAULT_HOURS, DEFAULT_TYPES } from '../../hours/hours.js';
import type { State } from '../../state/types.js';
import type { TaskDto } from '../../tasks/types.js';
import { alerts, due, evening, morning, week } from '../words.js';

const ZONE = 'America/Los_Angeles';
const at = (iso: string) => DateTime.fromISO(iso, { zone: ZONE }).toMillis();

const task = (id: string, over: Partial<TaskDto> = {}): TaskDto => ({
  id,
  title: id,
  priority: 2,
  durationMin: 60,
  doneMin: 0,
  minChunkMin: 30,
  blocks: [],
  tags: [],
  notes: '',
  status: 'open',
  missedCount: 0,
  createdAt: 0,
  completedAt: null,
  habitId: null,
  dueDate: null,
  startDate: null,
  fixedAt: null,
  ...over,
});
const block = (
  taskId: string,
  start: string,
  end: string,
  status = 'planned'
) =>
  ({
    id: `${taskId}@${start}`,
    taskId,
    start: at(start),
    end: at(end),
    status,
  }) as State['blocks'][number];
const event = (title: string, start: string, end: string, blocks = true) =>
  ({
    id: title,
    calendarId: 'c',
    title,
    start: at(start),
    end: at(end),
    allDay: false,
    blocks,
  }) as State['events'][number];
const kept = (
  name: string,
  start: string,
  end: string,
  clash: string | null = null
) => ({
  id: name,
  personId: name,
  name,
  start: at(start),
  end: at(end),
  clash,
});
const person = (over: Partial<State['people'][number]> = {}) => ({
  id: 'p',
  name: 'Sam',
  times: 1,
  weeks: 3,
  sessionMin: 120,
  lastAt: null,
  nextAt: null,
  missing: [0, 0] as [number, number],
  dueAt: null,
  overdue: false,
  ...over,
});

/** A long Tuesday with nothing on it, unless said otherwise. */
const state = (now: string, over: Partial<State> = {}): State =>
  ({
    now: at(now),
    tasks: [],
    blocks: [],
    events: [],
    kept: [],
    people: [],
    accounts: [],
    hours: {
      ...DEFAULT_HOURS,
      types: DEFAULT_TYPES,
      days: { '2027-01-12': 'long', '2027-01-13': 'short' },
    },
    plan: { late: [], unscheduled: [], urgent: [], busy: [], weeks: [], at: 0 },
    settings: {
      zone: ZONE,
      morningAt: '07:30',
      eveningAt: 'work',
      weekAt: '17:00',
      alerts: true,
    },
    ...over,
  }) as unknown as State;

test('the brief: set times, three things that matter, what is yours, and who for', () => {
  const m = morning(
    state('2027-01-12T07:30', {
      tasks: [
        task('Spec', { priority: 1 }),
        task('Reviews', { priority: 3 }),
        task('Deck'),
        task('Tidy inbox', { priority: 4 }),
        task('Renew registration', { priority: 4, dueDate: '2027-01-12' }),
        task('Dentist', { fixedAt: '2027-01-12T16:15' }),
      ],
      blocks: [
        block('Tidy inbox', '2027-01-12T09:00', '2027-01-12T09:30'),
        block('Reviews', '2027-01-12T10:00', '2027-01-12T11:00'),
        block('Spec', '2027-01-12T11:00', '2027-01-12T13:00'),
        block('Deck', '2027-01-12T14:00', '2027-01-12T15:00'),
        block('Spec', '2027-01-12T15:00', '2027-01-12T16:00'),
        block('Dentist', '2027-01-12T16:15', '2027-01-12T17:15'),
        block('Deck', '2027-01-13T09:00', '2027-01-13T10:00'),
      ],
      events: [
        event('Standup', '2027-01-12T09:30', '2027-01-12T10:00'),
        event('Someone is away', '2027-01-12T10:00', '2027-01-12T11:00', false),
      ],
      kept: [kept('Alex', '2027-01-12T21:15', '2027-01-12T22:00')],
    })
  );
  assert.deepEqual(m, {
    key: 'morning:2027-01-12',
    kind: 'Daily',
    title: 'Long day: 6 h 30 min planned',
    body: [
      '9:30 AM Standup and 4:15 PM Dentist.',
      'What matters: Spec, Deck and Reviews.',
      'Due today: Renew registration.',
      'Kept free: 9:15 PM Alex.',
    ].join('\n'),
    url: '/',
  });
});

test('nothing on the day, nothing sent', () => {
  assert.equal(morning(state('2027-01-12T07:30')), null);
});

test('the close: what to confirm, what was done, and tomorrow', () => {
  const m = evening(
    state('2027-01-12T21:00', {
      tasks: [task('a'), task('b')],
      blocks: [
        block('a', '2027-01-12T09:00', '2027-01-12T11:30', 'done'),
        block('b', '2027-01-12T20:00', '2027-01-12T20:55'),
        block('b', '2027-01-13T09:30', '2027-01-13T10:30'),
      ],
      events: [event('Standup', '2027-01-13T09:00', '2027-01-13T09:15')],
    })
  );
  assert.equal(
    m.body,
    '1 block to confirm. 2 h 30 min done. Tomorrow: short day, from 9 AM.'
  );
  assert.match(evening(state('2027-01-14T21:00'), 2).body, /^2 blocks to/);
  assert.equal(
    evening(state('2027-01-14T21:00')).body,
    'Nothing left to confirm. Tomorrow is empty.'
  );
});

test('Sunday asks only for what is not set yet', () => {
  const S = state('2027-01-10T17:00', {
    people: [person({ missing: [0, 2] })],
  });
  assert.equal(
    week(S)?.body,
    'Pick how long 3 days will be, then find 2 times for people. Work fills in around it.'
  );
  const set = {
    ...S.hours,
    days: Object.fromEntries(
      [11, 12, 13, 14, 15].map((d) => [`2027-01-${d}`, 'long'])
    ),
  };
  assert.equal(week({ ...S, hours: set })?.url, '/people');
  assert.equal(week({ ...S, hours: set, people: [] }), null);
  const full = {
    ...S.plan,
    weeks: [{ start: '2027-01-11', openMin: 3000, mustMin: 3150 }],
  };
  assert.equal(
    week({ ...S, hours: set, people: [], plan: full })?.body,
    'Take out 2 h 30 min: more has to happen than fits.'
  );
});

test('alerts: what is at risk, most pressing first', () => {
  const S = state('2027-01-12T10:00', {
    tasks: [
      task('Report', { dueDate: '2027-01-14', durationMin: 180, doneMin: 30 }),
      task('Garage', { missedCount: 3 }),
      task('Run', { missedCount: 9, habitId: 'h' }),
    ],
    plan: { late: ['Report'] } as State['plan'],
    kept: [
      kept('Alex', '2027-01-13T19:30', '2027-01-13T22:00', 'Launch review'),
      kept('Sam', '2027-01-14T19:30', '2027-01-14T22:00'),
    ],
    accounts: [
      {
        id: 'x',
        address: 'a@b.c',
        error: 'It ended.',
        readAt: at('2027-01-12T02:00'),
      },
      {
        id: 'y',
        address: 'd@e.f',
        error: 'Slow.',
        readAt: at('2027-01-12T09:00'),
      },
    ] as State['accounts'],
    people: [
      person({
        overdue: true,
        dueAt: at('2027-01-10T00:00'),
        lastAt: at('2026-12-15T18:00'),
      }),
    ],
  });
  const found = alerts(S);
  assert.deepEqual(
    found.map((a) => a.title),
    [
      'Your time with Alex is at risk',
      "Report won't be done in time",
      'a@b.c stopped updating',
      'Garage keeps slipping',
      'Time to see Sam',
    ]
  );
  assert.equal(
    found[0].body,
    '"Launch review" runs into Wednesday 7:30 PM. Move one of them.'
  );
  assert.equal(
    found[1].body,
    'It is due Thursday, Jan 14 and still needs 2 h 30 min. Shorten it, or make room.'
  );
  assert.match(found[4].body, /4 weeks ago/);
});

test('each comes at its time, and alerts keep out of the way', () => {
  const S = (now: string, over: Partial<State> = {}) =>
    state(now, {
      tasks: [task('a', { missedCount: 3 })],
      blocks: [block('a', '2027-01-12T09:00', '2027-01-12T10:00')],
      ...over,
    });
  const keys = (s: State) => due(s).map((m) => m.key.split(':')[0]);
  assert.deepEqual(keys(S('2027-01-12T07:29')), []);
  assert.deepEqual(keys(S('2027-01-12T07:30')), ['morning', 'stuck']);
  assert.deepEqual(keys(S('2027-01-12T10:31')), ['stuck']);
  // A long day ends at nine, when alerts have stopped.
  assert.deepEqual(keys(S('2027-01-12T21:02')), ['evening']);
  assert.deepEqual(keys(S('2027-01-12T23:01')), []);
  // A short one ends at seven.
  assert.deepEqual(keys(S('2027-01-13T19:00')), ['evening', 'stuck']);
  assert.deepEqual(
    keys(
      S('2027-01-13T20:00', {
        kept: [kept('Alex', '2027-01-13T19:30', '2027-01-13T22:00')],
      })
    ),
    ['evening']
  );
  // Turned off.
  const off = {
    ...S('2027-01-12T07:30').settings,
    morningAt: null,
    alerts: false,
  };
  assert.deepEqual(keys(S('2027-01-12T07:30', { settings: off })), []);
  // The week is laid out on a Sunday only.
  assert.deepEqual(keys(S('2027-01-17T17:05')), ['week', 'stuck']);
  assert.deepEqual(keys(S('2027-01-16T17:05')), ['stuck']);
});
