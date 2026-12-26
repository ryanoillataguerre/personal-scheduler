// The cookies that sign-in rests on. Server-side only: both are HttpOnly, so
// nothing running in the browser can read them.
//
//   session  the session token. The catch-all API route passes it to the
//            backend as a bearer token; the backend decides whether it is good.
//   oauth    the `state` of a sign-in under way, checked when Google sends
//            the person back, so a sign-in can only finish in the browser
//            that started it.

import type { NextResponse } from 'next/server';

const DAY = 86_400;
/** As long as a session lasts on the backend. Renewed on use. */
export const SESSION_MAX_AGE = 30 * DAY;
/** Long enough to get through Google's pages. */
export const OAUTH_MAX_AGE = 10 * 60;

/**
 * Whether Dayloop is served over HTTPS, read from BASE_URL. Over plain
 * http://localhost in development, cookies cannot be Secure, and so cannot
 * carry the __Host- prefix either.
 */
export const isSecure = (): boolean =>
  (process.env.BASE_URL ?? '').startsWith('https://');

// __Host- makes the browser refuse the cookie unless it is Secure, has
// Path=/ and no Domain, so no other site on a related domain can plant one.
const named = (name: string) => (isSecure() ? `__Host-${name}` : name);

export const sessionCookieName = (): string => named('dayloop_session');
export const oauthCookieName = (): string => named('dayloop_oauth');

export const cookieOptions = (maxAge: number) => ({
  httpOnly: true,
  secure: isSecure(),
  sameSite: 'lax' as const,
  path: '/',
  maxAge,
});

/** The cookies of a request: `request.cookies`. */
interface Jar {
  get(name: string): { value: string } | undefined;
}

export const readSession = (cookies: Jar): string | null =>
  cookies.get(sessionCookieName())?.value || null;

export const setSession = (response: NextResponse, token: string): void => {
  response.cookies.set(
    sessionCookieName(),
    token,
    cookieOptions(SESSION_MAX_AGE)
  );
};

export const clearSession = (response: NextResponse): void => {
  response.cookies.set(sessionCookieName(), '', cookieOptions(0));
};

/** A sign-in under way. */
export interface OAuthFlow {
  /** The random value sent to Google, which must come back unchanged. */
  state: string;
  /** Started from "Connect" in Settings: turn calendar use back on. */
  connect: boolean;
  /** Google's consent screen was asked for, so do not ask a second time. */
  consent: boolean;
  /** Adding another Google account to read, not signing in. */
  link?: boolean;
}

export const readOAuthFlow = (cookies: Jar): OAuthFlow | null => {
  const raw = cookies.get(oauthCookieName())?.value;
  if (!raw) return null;
  try {
    const flow = JSON.parse(raw) as Partial<OAuthFlow> | null;
    if (!flow || typeof flow.state !== 'string' || flow.state === '') {
      return null;
    }
    return {
      state: flow.state,
      connect: flow.connect === true,
      consent: flow.consent === true,
      ...(flow.link === true && { link: true }),
    };
  } catch {
    return null;
  }
};

export const setOAuthFlow = (response: NextResponse, flow: OAuthFlow): void => {
  response.cookies.set(
    oauthCookieName(),
    JSON.stringify(flow),
    cookieOptions(OAUTH_MAX_AGE)
  );
};

export const clearOAuthFlow = (response: NextResponse): void => {
  response.cookies.set(oauthCookieName(), '', cookieOptions(0));
};
