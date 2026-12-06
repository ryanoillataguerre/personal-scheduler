// The route handlers that sign-in rests on, with the backend played by a
// stand-in for fetch.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET as api, POST as apiPost } from '../api/[...path]/route';
import { POST as signOut } from '../api/signout/route';
import { GET as oauth } from '../oauth/[action]/route';

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
}
let calls: Call[];
/** Have the backend answer the next calls with these, in order. */
function backend(...answers: [number, unknown][]) {
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({
        url,
        method: init.method ?? 'GET',
        headers: init.headers as Record<string, string>,
        body: init.body as string | undefined,
      });
      const [status, body] = answers.shift() ?? [500, {}];
      return new Response(JSON.stringify(body), { status });
    })
  );
}

const request = (
  path: string,
  init: { method?: string; headers?: Record<string, string>; body?: string } = {}
) => new NextRequest(`http://dayloop.test${path}`, init);
const pathOf = (...path: string[]) => ({ params: Promise.resolve({ path }) });
const action = (name: string) => ({ params: Promise.resolve({ action: name }) });
const cookies = (response: Response) =>
  response.headers.getSetCookie().join('\n');

beforeEach(() => {
  process.env.BASE_URL = 'http://localhost:3000';
  process.env.API_URL = 'http://backend.test';
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.BASE_URL;
  delete process.env.API_URL;
});

describe('/api/*', () => {
  it('passes the session on as a bearer token, with the visitor address', async () => {
    backend([200, { data: { now: 1 } }]);
    const response = await api(
      request('/api/state', {
        headers: {
          cookie: 'dayloop_session=tok123',
          // Only the last entry was written by our own proxy.
          'x-forwarded-for': '6.6.6.6, 203.0.113.9',
        },
      }),
      pathOf('state')
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: { now: 1 } });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('http://backend.test/state');
    expect(calls[0].headers).toEqual({
      Authorization: 'Bearer tok123',
      'X-Dayloop-Client': '203.0.113.9',
    });
    // The cookie is given its full time again, as the session is.
    expect(cookies(response)).toContain('dayloop_session=tok123');
    expect(cookies(response)).toContain(`Max-Age=${30 * 86_400}`);
  });

  it('clears the cookie when the backend says the session is no good', async () => {
    backend([
      401,
      { error: { name: 'UnauthorizedError', message: 'Sign in to continue.' } },
    ]);
    const response = await api(
      request('/api/state', { headers: { cookie: 'dayloop_session=old' } }),
      pathOf('state')
    );
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: { name: 'UnauthorizedError', message: 'Sign in to continue.' },
    });
    expect(cookies(response)).toContain('dayloop_session=;');
    expect(cookies(response)).toContain('Max-Age=0');
  });

  it('sends no token without a cookie, and leaves other errors alone', async () => {
    backend(
      [401, { error: { name: 'UnauthorizedError', message: 'Sign in to continue.' } }],
      [403, { error: { name: 'ForbiddenError', message: 'Only the owner of this server can do that.' } }]
    );
    const anonymous = await api(request('/api/state'), pathOf('state'));
    expect(anonymous.status).toBe(401);
    expect(calls[0].headers.Authorization).toBeUndefined();

    const refused = await api(
      request('/api/invites', { headers: { cookie: 'dayloop_session=tok' } }),
      pathOf('invites')
    );
    expect(refused.status).toBe(403);
    expect(cookies(refused)).toBe('');
  });

  it("passes X-Dayloop on only when the browser sent it, and never adds it", async () => {
    backend([403, { error: { name: 'ForbiddenError', message: 'Missing X-Dayloop header.' } }], [200, { data: {} }]);
    await apiPost(
      request('/api/tasks', { method: 'POST', body: '{}', headers: { cookie: 'dayloop_session=tok' } }),
      pathOf('tasks')
    );
    expect(calls[0].headers['X-Dayloop']).toBeUndefined();
    await apiPost(
      request('/api/tasks', {
        method: 'POST',
        body: '{}',
        headers: { cookie: 'dayloop_session=tok', 'x-dayloop': '1' },
      }),
      pathOf('tasks')
    );
    expect(calls[1].headers['X-Dayloop']).toBe('1');
  });

  it("does not open the backend's sign-in routes to the browser", async () => {
    backend();
    const response = await apiPost(
      request('/api/auth/google/callback', { method: 'POST', body: '{"code":"x"}' }),
      pathOf('auth', 'google', 'callback')
    );
    expect(response.status).toBe(404);
    // Nor by another spelling: the backend matches paths whatever their case.
    const shouted = await apiPost(
      request('/api/AUTH/Google/callback', { method: 'POST', body: '{"code":"x"}' }),
      pathOf('AUTH', 'Google', 'callback')
    );
    expect(shouted.status).toBe(404);
    // Microsoft's, the list of providers, which only the sign-in page needs,
    // and any of them reached by a detour that fetch would straighten out.
    for (const parts of [
      ['auth', 'microsoft', 'callback'],
      ['auth', 'Microsoft', 'start'],
      ['auth', 'providers'],
      ['x', '..', 'auth', 'microsoft', 'callback'],
      ['.', 'auth', 'google', 'callback'],
    ]) {
      const blocked = await apiPost(
        request(`/api/${parts.join('/')}`, { method: 'POST', body: '{}' }),
        pathOf(...parts)
      );
      expect(blocked.status).toBe(404);
    }
    expect(calls).toHaveLength(0);
  });

  it('does not put the cookie back on calls other than the state refresh', async () => {
    backend([200, { data: { ok: true } }]);
    const response = await apiPost(
      request('/api/auth/signout-all', {
        method: 'POST',
        headers: { cookie: 'dayloop_session=tok', 'x-dayloop': '1' },
      }),
      pathOf('auth', 'signout-all')
    );
    expect(response.status).toBe(200);
    expect(cookies(response)).toBe('');
  });
});

describe('/api/signout', () => {
  it('ends the session and drops the cookie', async () => {
    backend([200, { data: { ok: true } }]);
    const response = await signOut(
      request('/api/signout', {
        method: 'POST',
        headers: { cookie: 'dayloop_session=tok', 'x-dayloop': '1' },
      })
    );
    expect(response.status).toBe(200);
    expect(calls[0].url).toBe('http://backend.test/auth/signout');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].headers.Authorization).toBe('Bearer tok');
    expect(cookies(response)).toContain('Max-Age=0');
  });

  it('drops the cookie even when the session was already gone', async () => {
    backend([401, { error: { name: 'UnauthorizedError', message: 'Sign in to continue.' } }]);
    const response = await signOut(
      request('/api/signout', {
        method: 'POST',
        headers: { cookie: 'dayloop_session=tok', 'x-dayloop': '1' },
      })
    );
    expect(response.status).toBe(200);
    expect(cookies(response)).toContain('Max-Age=0');
  });

  it('is refused from another website, which cannot send the header', async () => {
    backend();
    const response = await signOut(
      request('/api/signout', { method: 'POST', headers: { cookie: 'dayloop_session=tok' } })
    );
    expect(response.status).toBe(403);
    expect(calls).toHaveLength(0);
    expect(cookies(response)).toBe('');
  });
});

describe('/oauth/*', () => {
  const flow = (o: object) =>
    `dayloop_oauth=${encodeURIComponent(JSON.stringify(o))}`;

  it('start keeps the state in a cookie and goes to Google', async () => {
    backend([200, { data: { url: 'https://accounts.google.com/o?x=1', state: 'st4te' } }]);
    const response = await oauth(request('/oauth/start'), action('start'));
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('https://accounts.google.com/o?x=1');
    expect(calls[0].url).toBe('http://backend.test/auth/google/start');
    const set = decodeURIComponent(cookies(response));
    expect(set).toContain(
      'dayloop_oauth={"state":"st4te","provider":"google","connect":false,"consent":false}'
    );
    expect(set).toContain('Max-Age=600');
  });

  it('start with Microsoft goes to Microsoft and remembers that it did', async () => {
    backend([200, { data: { url: 'https://login.microsoftonline.com/x', state: 'st4te' } }]);
    const response = await oauth(request('/oauth/start?provider=microsoft'), action('start'));
    expect(response.headers.get('location')).toBe('https://login.microsoftonline.com/x');
    expect(calls[0].url).toBe('http://backend.test/auth/microsoft/start');
    expect(decodeURIComponent(cookies(response))).toContain('"provider":"microsoft"');
  });

  it('start with a provider it does not know goes back to sign-in, without asking the backend', async () => {
    backend();
    const response = await oauth(request('/oauth/start?provider=../users'), action('start'));
    expect(response.headers.get('location')).toBe('/signin?error=failed');
    expect(calls).toHaveLength(0);
  });

  it('start from Connect asks for the consent screen', async () => {
    backend([200, { data: { url: 'https://accounts.google.com/o', state: 's' } }]);
    const response = await oauth(request('/oauth/start?connect=1'), action('start'));
    expect(calls[0].url).toBe('http://backend.test/auth/google/start?consent=1');
    expect(decodeURIComponent(cookies(response))).toContain('"connect":true,"consent":true');
  });

  it('callback with the right state signs in and sets the session cookie', async () => {
    backend([200, { data: { token: 'newtok', expiresAt: 1, reconsent: false } }]);
    const response = await oauth(
      request('/oauth/callback?code=c0de&state=st4te', {
        headers: {
          cookie: flow({ state: 'st4te', connect: false, consent: false }),
          'user-agent': 'TestBrowser/1',
        },
      }),
      action('callback')
    );
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('/');
    expect(calls[0].url).toBe('http://backend.test/auth/google/callback');
    expect(calls[0].method).toBe('POST');
    expect(JSON.parse(calls[0].body!)).toEqual({ code: 'c0de', connect: false });
    expect(calls[0].headers['User-Agent']).toBe('TestBrowser/1');
    expect(calls[0].headers.Authorization).toBeUndefined(); // no session before this
    const set = cookies(response);
    expect(set).toContain('dayloop_session=newtok');
    expect(set).toContain('HttpOnly');
    expect(set).toContain('dayloop_oauth=;'); // used once
  });

  it('callback refuses a state that is not the one in the cookie, without asking the backend', async () => {
    backend();
    for (const cookie of [
      flow({ state: 'other', connect: false, consent: false }),
      '', // a link opened in a browser that never started a sign-in
    ]) {
      const response = await oauth(
        request('/oauth/callback?code=c0de&state=st4te', { headers: cookie ? { cookie } : {} }),
        action('callback')
      );
      expect(response.headers.get('location')).toBe('/signin?error=expired');
      expect(cookies(response)).not.toContain('dayloop_session');
    }
    expect(calls).toHaveLength(0);
  });

  it('callback after Cancel at Google goes back to sign-in', async () => {
    backend();
    const response = await oauth(
      request('/oauth/callback?error=access_denied&state=st4te', {
        headers: { cookie: flow({ state: 'st4te', connect: false, consent: false }) },
      }),
      action('callback')
    );
    expect(response.headers.get('location')).toBe('/signin?error=cancelled');
    expect(calls).toHaveLength(0);
  });

  it('callback for an address that is not invited names it on its own page', async () => {
    backend([
      403,
      {
        error: {
          name: 'NotInvited',
          message: 'This account is not on the invite list.',
          details: { email: 'sam+x@example.com' },
        },
      },
    ]);
    const response = await oauth(
      request('/oauth/callback?code=c&state=s', {
        headers: { cookie: flow({ state: 's', connect: false, consent: false }) },
      }),
      action('callback')
    );
    expect(response.headers.get('location')).toBe(
      '/not-invited?email=sam%2Bx%40example.com'
    );
    expect(cookies(response)).not.toContain('dayloop_session');
  });

  it('callback keeps other failures general', async () => {
    backend([403, { error: { name: 'ForbiddenError', message: 'Sign-in did not work with this Google account.' } }]);
    const response = await oauth(
      request('/oauth/callback?code=c&state=s', {
        headers: { cookie: flow({ state: 's', connect: false, consent: false }) },
      }),
      action('callback')
    );
    expect(response.headers.get('location')).toBe('/signin?error=failed');
  });

  it('callback goes through consent once more for a refresh token, and only once', async () => {
    backend(
      [200, { data: { token: 't1', expiresAt: 1, reconsent: true } }],
      [200, { data: { token: 't2', expiresAt: 1, reconsent: true } }]
    );
    const first = await oauth(
      request('/oauth/callback?code=c&state=s', {
        headers: { cookie: flow({ state: 's', connect: false, consent: false }) },
      }),
      action('callback')
    );
    expect(first.headers.get('location')).toBe('/oauth/start?provider=google&consent=1');
    expect(cookies(first)).toContain('dayloop_session=t1');

    const second = await oauth(
      request('/oauth/callback?code=c&state=s', {
        headers: { cookie: flow({ state: 's', connect: false, consent: true }) },
      }),
      action('callback')
    );
    expect(second.headers.get('location')).toBe('/');
  });

  it('callback from Connect returns to Settings', async () => {
    backend([200, { data: { token: 't', expiresAt: 1, reconsent: false } }]);
    const response = await oauth(
      request('/oauth/callback?code=c&state=s', {
        headers: { cookie: flow({ state: 's', connect: true, consent: true }) },
      }),
      action('callback')
    );
    expect(response.headers.get('location')).toBe('/settings');
    expect(JSON.parse(calls[0].body!)).toEqual({ code: 'c', connect: true });
  });

  it('callback for Microsoft goes to the backend for Microsoft', async () => {
    backend([200, { data: { token: 't', expiresAt: 1, reconsent: false } }]);
    const response = await oauth(
      request('/oauth/callback?code=c&state=s', {
        headers: {
          cookie: flow({ state: 's', provider: 'microsoft', connect: false, consent: false }),
        },
      }),
      action('callback')
    );
    expect(calls[0].url).toBe('http://backend.test/auth/microsoft/callback');
    expect(response.headers.get('location')).toBe('/');
  });

  it('callback for an address that signs in the other way says which way', async () => {
    for (const theirs of ['google', 'microsoft']) {
      backend([
        403,
        {
          error: {
            name: 'WrongProvider',
            message: 'This address signs in with someone else.',
            details: { provider: theirs },
          },
        },
      ]);
      const response = await oauth(
        request('/oauth/callback?code=c&state=s', {
          headers: { cookie: flow({ state: 's', connect: false, consent: false }) },
        }),
        action('callback')
      );
      expect(response.headers.get('location')).toBe(`/signin?error=use-${theirs}`);
      expect(cookies(response)).not.toContain('dayloop_session');
    }
  });
});
