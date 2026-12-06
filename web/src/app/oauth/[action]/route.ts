import { timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  callerHeaders,
  serverRequest,
  ServerAPIError,
  visitorAddress,
} from '@/lib/api-server';
import { isProvider, startPath } from '@/lib/providers';
import {
  clearOAuthFlow,
  readOAuthFlow,
  setOAuthFlow,
  setSession,
} from '@/lib/session';

// Signing in with Google or Microsoft. The OAuth clients registered with both
// send people back to BASE_URL/oauth/callback, so both steps are served here.
//
//   /oauth/start     asks the backend for the provider's address and a
//                    random `state`, keeps both in a cookie, and goes there
//   /oauth/callback  checks the state against the cookie, hands the code to
//                    the backend for that provider, and sets the session
//                    cookie
//
// The state cookie ties a sign-in to the browser that started it. Without
// it, a link made by someone else could sign a person in to the wrong account.
//
//   /oauth/start?provider=microsoft  sign in with Microsoft. Google without it
//   /oauth/start?connect=1           from "Connect" in Settings: turn the
//                                    calendar back on, and have the provider
//                                    show its consent screen
//   /oauth/start?consent=1           have the provider show its consent screen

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

async function start(request: NextRequest) {
  const query = request.nextUrl.searchParams;
  const provider = query.get('provider') ?? 'google';
  if (!isProvider(provider)) return go('/signin?error=failed');
  const connect = query.get('connect') === '1';
  const consent = connect || query.get('consent') === '1';
  let begun: { url: string; state: string };
  try {
    begun = await serverRequest({
      path: `/auth/${provider}/start`,
      search: consent ? '?consent=1' : '',
      headers: { 'X-Dayloop-Client': visitorAddress(request.headers) },
    });
  } catch (error) {
    return go(`/signin?error=${reason(error)}`);
  }
  const response = go(begun.url);
  setOAuthFlow(response, { state: begun.state, provider, connect, consent });
  return response;
}

async function callback(request: NextRequest) {
  const query = request.nextUrl.searchParams;
  const flow = readOAuthFlow(request.cookies);
  /** Give up: back to where the person started, with the flow forgotten. */
  const stop = (error: string) => {
    const response = go(flow?.connect ? '/settings' : `/signin?error=${error}`);
    clearOAuthFlow(response);
    return response;
  };

  // They pressed Cancel at the provider, or it refused.
  if (query.get('error')) return stop('cancelled');
  const code = query.get('code');
  const state = query.get('state');
  if (!flow || !code || !state || !sameText(state, flow.state)) {
    return stop('expired');
  }

  let signedIn: { token: string; reconsent: boolean };
  try {
    signedIn = await serverRequest({
      method: 'POST',
      path: `/auth/${flow.provider}/callback`,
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
    // The address signs in with the other provider: say which.
    if (error instanceof ServerAPIError && error.errorName === 'WrongProvider') {
      const theirs = (error.details as { provider?: unknown } | undefined)
        ?.provider;
      if (isProvider(theirs)) return stop(`use-${theirs}`);
    }
    return stop(reason(error));
  }

  // Google sends a refresh token only with its consent screen. If the
  // calendar could not be kept for want of one, go through once more with
  // the screen asked for. Once only: `consent` says it has been done.
  const again = signedIn.reconsent && !flow.consent;
  const response = go(
    again
      ? startPath(flow.provider, { consent: true })
      : flow.connect
        ? '/settings'
        : '/'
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
