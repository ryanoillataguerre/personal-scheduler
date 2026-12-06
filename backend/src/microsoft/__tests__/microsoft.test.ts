import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Tokens } from '../../auth/oauth.js';
import {
  busyFrom,
  GraphError,
  OutlookApi,
  outlookCalendar,
} from '../calendar.js';
import {
  calendarGranted,
  CONSUMER_TENANT,
  identityFrom,
  TokenError,
} from '../oauth.js';

// Nothing here talks to Microsoft.

const CLIENT = 'client-id';
const NOW = Date.parse('2026-12-07T16:00:00Z');
const WORK_TENANT = '72f988bf-0000-0000-0000-000000000000';

/** An ID token with these claims. Its signature is not read, so it has none. */
const idToken = (claims: Record<string, unknown>) =>
  [
    Buffer.from('{"alg":"none"}').toString('base64url'),
    Buffer.from(JSON.stringify(claims)).toString('base64url'),
    '',
  ].join('.');

const claims = (tid: string, extra: Record<string, unknown> = {}) => ({
  aud: CLIENT,
  iss: `https://login.microsoftonline.com/${tid}/v2.0`,
  tid,
  oid: 'object-1',
  exp: NOW / 1000 + 3600,
  email: ' Friend@Outlook.com ',
  name: 'A Friend',
  ...extra,
});

test('a personal account is known by tenant and object id, and its address is verified', () => {
  assert.deepEqual(
    identityFrom(idToken(claims(CONSUMER_TENANT)), CLIENT, NOW),
    {
      id: `${CONSUMER_TENANT}:object-1`,
      email: 'friend@outlook.com',
      emailVerified: true,
      name: 'A Friend',
    }
  );
});

test("a work account's address is verified only with xms_edov", () => {
  const read = (extra: Record<string, unknown>) =>
    identityFrom(idToken(claims(WORK_TENANT, extra)), CLIENT, NOW);
  // The tenant's admin can set `email` to anything.
  assert.equal(read({}).emailVerified, false);
  assert.equal(read({ xms_edov: false }).emailVerified, false);
  assert.equal(read({ xms_edov: true }).emailVerified, true);
  assert.equal(read({ xms_edov: 'true' }).emailVerified, true);
  // No address at all is never verified.
  assert.deepEqual(
    [
      read({ email: undefined, xms_edov: true }).email,
      read({ email: undefined, xms_edov: true }).emailVerified,
    ],
    ['', false]
  );
});

test('an ID token for another app, from the wrong issuer, ended, or naming nobody is refused', () => {
  const bad: [Record<string, unknown>, RegExp][] = [
    [{ aud: 'another-app' }, /another app/],
    [{ iss: 'https://login.example.com/x/v2.0' }, /wrong issuer/],
    [
      { iss: `https://login.microsoftonline.com/${WORK_TENANT}/v2.0` },
      /wrong issuer/,
    ],
    [{ tid: undefined }, /wrong issuer/],
    [{ exp: NOW / 1000 - 3600 }, /expired/],
    [{ oid: undefined }, /names no account/],
  ];
  for (const [extra, message] of bad) {
    assert.throws(
      () => identityFrom(idToken(claims(CONSUMER_TENANT, extra)), CLIENT, NOW),
      message,
      JSON.stringify(extra)
    );
  }
  assert.throws(() => identityFrom('not-a-jwt', CLIENT, NOW), /cannot be read/);
});

test('the calendar scope is recognised however Microsoft writes it', () => {
  assert.equal(
    calendarGranted('openid https://graph.microsoft.com/Calendars.ReadWrite'),
    true
  );
  assert.equal(calendarGranted('Calendars.ReadWrite User.Read profile'), true);
  assert.equal(calendarGranted('openid profile User.Read'), false);
  assert.equal(calendarGranted(undefined), false);
});

test('busy time is what is not free, cancelled or declined; times are UTC', () => {
  const at = (h: number) => ({
    dateTime: `2026-12-07T${String(h).padStart(2, '0')}:00:00.0000000`,
    timeZone: 'UTC',
  });
  const busy = busyFrom(
    [
      { start: at(9), end: at(10), showAs: 'busy' },
      { start: at(10), end: at(11), showAs: 'tentative' },
      { start: at(11), end: at(12), showAs: 'oof' },
      { start: at(12), end: at(13), showAs: 'free' },
      { start: at(13), end: at(14), showAs: 'workingElsewhere' },
      { start: at(14), end: at(15), showAs: 'busy', isCancelled: true },
      {
        start: at(15),
        end: at(16),
        showAs: 'busy',
        responseStatus: { response: 'declined' },
      },
      { start: at(16), end: at(16), showAs: 'busy' }, // no length
      {
        start: { dateTime: 'nonsense', timeZone: 'UTC' },
        end: at(18),
        showAs: 'busy',
      },
    ],
    'America/Los_Angeles'
  );
  const h = (n: number) =>
    Date.parse(`2026-12-07T${String(n).padStart(2, '0')}:00:00Z`);
  assert.deepEqual(busy, [
    { start: h(9), end: h(10) },
    { start: h(10), end: h(11) },
    { start: h(11), end: h(12) },
  ]);
});

test('an all-day event is busy for its days where the user is, not in UTC', () => {
  // Graph hands all-day events over at midnight on their dates.
  const day = (d: string) => ({
    dateTime: `${d}T00:00:00.0000000`,
    timeZone: 'UTC',
  });
  const away = {
    start: day('2026-12-08'),
    end: day('2026-12-10'),
    isAllDay: true,
    showAs: 'oof',
  };
  assert.deepEqual(busyFrom([away], 'America/Los_Angeles'), [
    // Two whole days in Los Angeles, from midnight there.
    {
      start: Date.parse('2026-12-08T08:00:00Z'),
      end: Date.parse('2026-12-10T08:00:00Z'),
    },
  ]);
  assert.deepEqual(busyFrom([away], 'Asia/Tokyo'), [
    {
      start: Date.parse('2026-12-07T15:00:00Z'),
      end: Date.parse('2026-12-09T15:00:00Z'),
    },
  ]);
  // An all-day event left as free, as Outlook makes them, blocks nothing.
  assert.deepEqual(
    busyFrom([{ ...away, showAs: 'free' }], 'America/Los_Angeles'),
    []
  );
});

/** Graph and the token endpoint, for one test: answers in order, and the requests made. */
function fakeGraph(answers: [number, unknown][]) {
  const requests: {
    method: string;
    url: string;
    auth: string;
    body?: unknown;
  }[] = [];
  const refreshes: string[] = [];
  const saved: Tokens[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    const headers = init.headers as Record<string, string>;
    requests.push({
      method: init.method ?? 'GET',
      url,
      auth: headers.Authorization,
      body: init.body ? JSON.parse(init.body as string) : undefined,
    });
    const [status, body] = answers.shift() ?? [500, {}];
    return new Response(status === 204 ? null : JSON.stringify(body), {
      status,
    });
  }) as typeof globalThis.fetch;
  return {
    requests,
    refreshes,
    saved,
    api: (tokens: Tokens, refresh?: () => Promise<Tokens>) =>
      new OutlookApi(tokens, async (t) => void saved.push(t), {
        fetch,
        refresh:
          refresh ??
          (async (token) => {
            refreshes.push(token);
            return {
              access_token: `new-${refreshes.length}`,
              refresh_token: 'r2',
              expiry_date: NOW + 3600_000,
            };
          }),
        now: () => NOW,
      }),
  };
}

const live: Tokens = {
  access_token: 'a1',
  refresh_token: 'r1',
  expiry_date: NOW + 3600_000,
};

test('an access token near its end is renewed first, once for calls made together, and kept', async () => {
  const g = fakeGraph([
    [200, { value: [] }],
    [200, { value: [] }],
  ]);
  const api = g.api({ ...live, expiry_date: NOW + 60_000 });
  await Promise.all([
    api.busy(['primary'], NOW, NOW + 1, 'UTC'),
    api.busy(['primary'], NOW, NOW + 1, 'UTC'),
  ]);
  assert.deepEqual(g.refreshes, ['r1']);
  assert.deepEqual(
    g.requests.map((r) => r.auth),
    ['Bearer new-1', 'Bearer new-1']
  );
  assert.deepEqual(g.saved, [
    { access_token: 'new-1', refresh_token: 'r2', expiry_date: NOW + 3600_000 },
  ]);
});

test('a 401 renews the token and tries once more', async () => {
  const g = fakeGraph([
    [401, { error: { code: 'InvalidAuthenticationToken' } }],
    [200, { value: [{ id: 'c1', name: 'Calendar', isDefaultCalendar: true }] }],
  ]);
  assert.deepEqual(await g.api(live).calendars(), [
    { id: 'c1', name: 'Calendar', primary: true },
  ]);
  assert.deepEqual(
    g.requests.map((r) => r.auth),
    ['Bearer a1', 'Bearer new-1']
  );
});

test('a refresh token that no longer works is described as access that expired', async () => {
  const g = fakeGraph([]);
  const api = g.api({ ...live, expiry_date: 0 }, async () => {
    throw new TokenError(
      'invalid_grant',
      'AADSTS70000: The grant has expired.'
    );
  });
  const e = await api.calendars().catch((err: unknown) => err);
  assert.equal(
    outlookCalendar.describe(e),
    'Outlook Calendar access expired. Connect it again in Settings.'
  );
  assert.equal(g.requests.length, 0);
});

test('busy time reads each chosen calendar, every page, and asks only for times', async () => {
  const next =
    'https://graph.microsoft.com/v1.0/me/calendar/calendarView?$skiptoken=x';
  const g = fakeGraph([
    [
      200,
      {
        value: [
          {
            start: { dateTime: '2026-12-07T17:00:00', timeZone: 'UTC' },
            end: { dateTime: '2026-12-07T18:00:00', timeZone: 'UTC' },
            showAs: 'busy',
          },
        ],
        '@odata.nextLink': next,
      },
    ],
    [200, { value: [] }],
    // A next link anywhere but Graph is not followed: the token would go with it.
    [200, { value: [], '@odata.nextLink': 'https://evil.example/steal' }],
  ]);
  const busy = await g
    .api(live)
    .busy(['primary', 'cal/2'], NOW, NOW + 3600_000, 'UTC');
  assert.deepEqual(busy, [
    {
      start: Date.parse('2026-12-07T17:00:00Z'),
      end: Date.parse('2026-12-07T18:00:00Z'),
    },
  ]);
  const [first, second, third] = g.requests;
  const url = new URL(first.url);
  assert.equal(url.pathname, '/v1.0/me/calendar/calendarView');
  assert.equal(
    url.searchParams.get('startDateTime'),
    new Date(NOW).toISOString()
  );
  assert.equal(
    url.searchParams.get('$select'),
    'start,end,isAllDay,showAs,isCancelled,responseStatus'
  );
  assert.equal(second.url, next);
  assert.equal(
    new URL(third.url).pathname,
    '/v1.0/me/calendars/cal%2F2/calendarView'
  );
  assert.equal(g.requests.length, 3);
});

test('a chosen calendar that is gone or no longer shared is left out; other failures are not', async () => {
  const meeting = {
    start: { dateTime: '2026-12-07T17:00:00', timeZone: 'UTC' },
    end: { dateTime: '2026-12-07T18:00:00', timeZone: 'UTC' },
    showAs: 'busy',
  };
  const g = fakeGraph([
    [404, { error: { code: 'ErrorItemNotFound', message: 'Gone.' } }],
    [403, { error: { code: 'ErrorAccessDenied', message: 'Not shared.' } }],
    [200, { value: [meeting] }],
    [503, { error: { code: 'ServiceUnavailable', message: 'Busy.' } }],
  ]);
  const api = g.api(live);
  assert.deepEqual(
    await api.busy(
      ['deleted', 'unshared', 'primary'],
      NOW,
      NOW + 3600_000,
      'UTC'
    ),
    [
      {
        start: Date.parse('2026-12-07T17:00:00Z'),
        end: Date.parse('2026-12-07T18:00:00Z'),
      },
    ]
  );
  await assert.rejects(
    api.busy(['primary'], NOW, NOW + 3600_000, 'UTC'),
    (e: Error) => e instanceof GraphError && e.status === 503
  );
});

test("Dayloop's calendar is made once: one already there by that name is used again", async () => {
  const g = fakeGraph([
    [200, { value: [{ id: 'mine', name: 'Dayloop', canEdit: true }] }],
    [200, { value: [{ id: 'theirs', name: 'Dayloop', canEdit: false }] }],
    [201, { id: 'made' }],
  ]);
  assert.equal(await g.api(live).createCalendar('Dayloop'), 'mine');
  assert.equal(await g.api(live).createCalendar('Dayloop'), 'made');
  assert.deepEqual(g.requests.at(-1)!.body, { name: 'Dayloop' });
});

test('events: an event deleted by hand is reported gone, and deleting one already gone is fine', async () => {
  const event = {
    blockId: 'b',
    taskId: 't',
    title: 'Write',
    description: '',
    start: new Date(NOW),
    end: new Date(NOW + 3600_000),
    reminderMin: null,
  };
  const g = fakeGraph([
    [201, { id: 'evt-1' }],
    [200, {}],
    [404, { error: { code: 'ErrorItemNotFound', message: 'Not found.' } }],
    [204, null],
    [404, { error: { code: 'ErrorItemNotFound' } }],
    [500, { error: { code: 'ErrorInternalServerError', message: 'Down.' } }],
  ]);
  const api = g.api(live);
  assert.equal(await api.insertEvent('cal-1', event), 'evt-1');
  assert.equal(await api.updateEvent('cal-1', 'evt-1', event), true);
  assert.equal(await api.updateEvent('cal-1', 'evt-1', event), false);
  await api.deleteEvent('cal-1', 'evt-1');
  await api.deleteEvent('cal-1', 'evt-1');
  await assert.rejects(
    api.deleteEvent('cal-1', 'evt-1'),
    (e: Error) =>
      e instanceof GraphError && e.status === 500 && e.message === 'Down.'
  );
  assert.deepEqual(
    g.requests.map((r) => `${r.method} ${new URL(r.url).pathname}`),
    [
      'POST /v1.0/me/calendars/cal-1/events',
      'PATCH /v1.0/me/events/evt-1',
      'PATCH /v1.0/me/events/evt-1',
      'DELETE /v1.0/me/events/evt-1',
      'DELETE /v1.0/me/events/evt-1',
      'DELETE /v1.0/me/events/evt-1',
    ]
  );
});
