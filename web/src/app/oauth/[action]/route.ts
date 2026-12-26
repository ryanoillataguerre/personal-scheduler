import { timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  callerHeaders,
  serverRequest,
  ServerAPIError,
  visitorAddress,
} from '@/lib/api-server';
import {
  clearOAuthFlow,
  readOAuthFlow,
  setOAuthFlow,
  setSession,
} from '@/lib/session';

// Google sign-in. The OAuth client registered with Google sends people back
// to BASE_URL/oauth/callback, so both steps are served here.
//
//   /oauth/start     asks the backend for Google's address and a random
//                    `state`, keeps the state in a cookie, and goes to Google
//   /oauth/callback  checks the state against the cookie, hands the code to
//                    the backend, and sets the session cookie
//
// The state cookie ties a sign-in to the browser that started it. Without
// it, a link made by someone else could sign a person in to the wrong account.
//
//   /oauth/start?connect=1   from "Connect" in Settings: turn the calendar
//                            back on, and have Google show its consent screen
//   /oauth/start?consent=1   have Google show its consent screen
//   /oauth/start?link=1      from "Add a Google account" in Settings: read
//                            that account's calendars. Who is signed in
//                            stays as it is.

type Context = { params: Promise<{ action: string }> };

/** Send the browser on. A relative address stays on the one the person is using. */
const go = (location: string) =>
  new NextResponse(null, {
    status: 302,
    headers: { Location: location, 'Cache-Control': 'no-store' },
  });

const sameText = (a: string, b: string): boolean => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** Why a sign-in failed, as the /signin page words it. */
const reason = (error: unknown): string => {
  if (!(error instanceof ServerAPIError)) return 'failed';
  if (error.statusCode === 429) return 'busy';
  if (error.statusCode === 502) return 'unreachable';
  return 'failed';
};

/** Begin adding a Google account. Only for someone who is signed in. */
async function startLink(request: NextRequest) {
  try {
    const begun = await serverRequest<{ url: string; state: string }>({
      path: '/calendars/google/start',
      headers: callerHeaders(request),
    });
    const response = go(begun.url);
    setOAuthFlow(response, {
      state: begun.state,
      connect: false,
      consent: true,
      link: true,
    });
    return response;
  } catch (error) {
    const signedOut = error instanceof ServerAPIError && error.statusCode === 401;
    return go(signedOut ? '/signin' : '/settings?link=failed');
  }
}

/** Finish adding one. The session cookie is left alone. */
async function finishLink(request: NextRequest, code: string) {
  let to = '/settings?link=done';
  try {
    await serverRequest({
      method: 'POST',
      path: '/calendars/google',
      body: JSON.stringify({ code }),
      headers: {
        'Content-Type': 'application/json',
        // As in callback: the state check has shown this began here.
        'X-Dayloop': '1',
        ...callerHeaders(request),
      },
    });
  } catch {
    to = '/settings?link=failed';
  }
  const response = go(to);
  clearOAuthFlow(response);
  return response;
}

async function start(request: NextRequest) {
  if (request.nextUrl.searchParams.get('link') === '1') return startLink(request);
  const connect = request.nextUrl.searchParams.get('connect') === '1';
  const consent =
    connect || request.nextUrl.searchParams.get('consent') === '1';
  let begun: { url: string; state: string };
  try {
    begun = await serverRequest({
      path: '/auth/google/start',
      search: consent ? '?consent=1' : '',
      headers: { 'X-Dayloop-Client': visitorAddress(request.headers) },
    });
  } catch (error) {
    return go(`/signin?error=${reason(error)}`);
  }
  const response = go(begun.url);
  setOAuthFlow(response, { state: begun.state, connect, consent });
  return response;
}

async function callback(request: NextRequest) {
  const query = request.nextUrl.searchParams;
  const flow = readOAuthFlow(request.cookies);
  /** Give up: back to where the person started, with the flow forgotten. */
  const stop = (error: string) => {
    const response = go(
      flow?.link
        ? '/settings?link=failed'
        : flow?.connect
          ? '/settings'
          : `/signin?error=${error}`
    );
    clearOAuthFlow(response);
    return response;
  };

  // They pressed Cancel at Google, or Google refused.
  if (query.get('error')) return stop('cancelled');
  const code = query.get('code');
  const state = query.get('state');
  if (!flow || !code || !state || !sameText(state, flow.state)) {
    return stop('expired');
  }
  if (flow.link) return finishLink(request, code);

  let signedIn: { token: string; reconsent: boolean };
  try {
    signedIn = await serverRequest({
      method: 'POST',
      path: '/auth/google/callback',
      body: JSON.stringify({ code, connect: flow.connect }),
      headers: {
        'Content-Type': 'application/json',
        // The state check above is what shows this request began in this
        // browser, so the header is added here and not asked of it.
        'X-Dayloop': '1',
        'User-Agent': request.headers.get('user-agent'),
        // The visitor's address, and the session this browser already has,
        // if any, so the backend can end it: the new one takes its place.
        ...callerHeaders(request),
      },
    });
  } catch (error) {
    if (error instanceof ServerAPIError && error.errorName === 'NotInvited') {
      const email = (error.details as { email?: unknown } | undefined)?.email;
      const response = go(
        `/not-invited?email=${encodeURIComponent(typeof email === 'string' ? email : '')}`
      );
      clearOAuthFlow(response);
      return response;
    }
    return stop(reason(error));
  }

  // Google sends a refresh token only with its consent screen. If the
  // calendar could not be kept for want of one, go through once more with
  // the screen asked for. Once only: `consent` says it has been done.
  const again = signedIn.reconsent && !flow.consent;
  const response = go(
    again ? '/oauth/start?consent=1' : flow.connect ? '/settings' : '/'
  );
  setSession(response, signedIn.token);
  clearOAuthFlow(response);
  return response;
}

export async function GET(request: NextRequest, { params }: Context) {
  const { action } = await params;
  if (action === 'start') return start(request);
  if (action === 'callback') return callback(request);
  return new NextResponse('Not found.', {
    status: 404,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}
