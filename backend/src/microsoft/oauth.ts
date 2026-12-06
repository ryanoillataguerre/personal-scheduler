// The calls to Microsoft that sign a person in, and that renew their access.
//
// Both kinds of Microsoft account come through the `common` endpoint:
// personal ones (Outlook.com, Hotmail, Live) and work or school ones
// (Microsoft 365). The app registration must allow both: see README.
import {
  redirectUri,
  type Identity,
  type OAuthProvider,
  type Tokens,
} from '../auth/oauth.js';
import { config } from '../utils/env.js';

const AUTHORITY = 'https://login.microsoftonline.com/common/oauth2/v2.0';

/**
 * Read and change the user's calendars. Microsoft Graph has nothing narrower
 * that can make a calendar and write to it, as Google's scopes can. What
 * Dayloop does with it is in microsoft/calendar.ts.
 */
export const CALENDAR_SCOPE = 'https://graph.microsoft.com/Calendars.ReadWrite';

/** `offline_access` is what gets a refresh token. */
const SCOPES = ['openid', 'email', 'profile', 'offline_access', CALENDAR_SCOPE];

/** The tenant every personal Microsoft account is in. */
export const CONSUMER_TENANT = '9188040d-6c67-4c5b-b112-36a304b66dad';

/** Allowance for a clock that is a little off, when checking expiry. */
const SKEW_MS = 5 * 60_000;

/** Microsoft's token endpoint said no. `code` is its OAuth error, such as invalid_grant. */
export class TokenError extends Error {
  constructor(
    public code: string,
    message: string
  ) {
    super(message);
    this.name = 'TokenError';
  }
}

type Fetch = typeof fetch;

/** Ask the token endpoint for tokens: for a code, or to renew. */
async function tokenRequest(
  params: Record<string, string>,
  http: Fetch = fetch,
  now = Date.now()
): Promise<Tokens> {
  const res = await http(`${AUTHORITY}/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: config.microsoftClientId,
      client_secret: config.microsoftClientSecret,
      scope: SCOPES.join(' '),
      ...params,
    }),
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || typeof body.access_token !== 'string') {
    // Its description runs on with trace and correlation ids: the first line says it.
    const description = String(body.error_description ?? '').split(/\r?\n/)[0];
    throw new TokenError(
      String(body.error ?? `http_${res.status}`),
      description || `Microsoft answered ${res.status}.`
    );
  }
  return {
    access_token: body.access_token,
    // Microsoft sends a new refresh token with each renewal, as a rule. When
    // it does not, the one already stored stays: tokens are merged.
    ...(typeof body.refresh_token === 'string'
      ? { refresh_token: body.refresh_token }
      : {}),
    expiry_date: now + Number(body.expires_in ?? 3600) * 1000,
    scope: typeof body.scope === 'string' ? body.scope : undefined,
    token_type: typeof body.token_type === 'string' ? body.token_type : null,
    ...(typeof body.id_token === 'string' ? { id_token: body.id_token } : {}),
  };
}

/** New tokens for a refresh token. Throws TokenError invalid_grant when it no longer works. */
export async function refreshTokens(
  refreshToken: string,
  http: Fetch = fetch
): Promise<Tokens> {
  const { id_token: _who, ...tokens } = await tokenRequest(
    { grant_type: 'refresh_token', refresh_token: refreshToken },
    http
  );
  return tokens;
}

/** Whether the calendar scope is among those granted. */
export const calendarGranted = (scope: string | undefined): boolean =>
  (scope ?? '')
    .toLowerCase()
    .split(' ')
    .some(
      (s) => s === 'calendars.readwrite' || s === CALENDAR_SCOPE.toLowerCase()
    );

/**
 * Who an ID token says signed in, after checking that it was issued for this
 * app, by Microsoft for the tenant it names, and has not ended.
 *
 * Its signature is not checked. The token came straight from Microsoft's
 * token endpoint over TLS, in answer to this app's own secret, which is what
 * vouches for it (OpenID Connect Core 1.0, 3.1.3.7, item 6).
 *
 * The id is "tenant id:object id". Microsoft recommends these two for telling
 * accounts apart, and unlike `sub` they stay the same if the app is
 * registered again.
 *
 * The address counts as verified only where Microsoft vouches for it. For a
 * work or school account, `email` is a field the tenant's own admin can set
 * to anything, so it is trusted only with `xms_edov`, the optional claim
 * that says the domain's owner is verified (README says how to turn it on).
 * A personal account's address is verified by Microsoft.
 */
export function identityFrom(
  idToken: string,
  clientId: string,
  now = Date.now()
): Identity {
  const payload = idToken.split('.')[1];
  let claims: Record<string, unknown>;
  try {
    claims = JSON.parse(Buffer.from(payload ?? '', 'base64url').toString());
  } catch {
    throw new Error('Microsoft sent an ID token that cannot be read.');
  }
  const { aud, iss, tid, oid, exp } = claims;
  if (aud !== clientId) {
    throw new Error('The Microsoft ID token was issued for another app.');
  }
  if (
    typeof tid !== 'string' ||
    !tid ||
    iss !== `https://login.microsoftonline.com/${tid}/v2.0`
  ) {
    throw new Error('The Microsoft ID token has the wrong issuer.');
  }
  if (typeof exp !== 'number' || exp * 1000 + SKEW_MS <= now) {
    throw new Error('The Microsoft ID token has expired.');
  }
  if (typeof oid !== 'string' || !oid) {
    throw new Error('The Microsoft ID token names no account.');
  }
  const email =
    typeof claims.email === 'string' ? claims.email.trim().toLowerCase() : '';
  const edov = claims.xms_edov === true || claims.xms_edov === 'true';
  return {
    id: `${tid}:${oid}`,
    email,
    emailVerified: email !== '' && (tid === CONSUMER_TENANT || edov),
    name: typeof claims.name === 'string' && claims.name ? claims.name : null,
  };
}

export const microsoftOAuth: OAuthProvider = {
  authUrl(state, consent) {
    const query = new URLSearchParams({
      client_id: config.microsoftClientId,
      response_type: 'code',
      redirect_uri: redirectUri(),
      response_mode: 'query',
      scope: SCOPES.join(' '),
      state,
      // Without consent, let people pick which of their accounts to use.
      prompt: consent ? 'consent' : 'select_account',
    });
    return `${AUTHORITY}/authorize?${query}`;
  },

  async exchange(code) {
    const now = Date.now();
    const tokens = await tokenRequest(
      {
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri(),
      },
      fetch,
      now
    );
    if (!tokens.id_token) throw new Error('Microsoft sent no ID token.');
    return {
      identity: identityFrom(tokens.id_token, config.microsoftClientId, now),
      tokens,
      calendarGranted: calendarGranted(tokens.scope),
    };
  },

  // Microsoft has no address for an app to hand back a person's grant. The
  // tokens are dropped, and people remove Dayloop themselves: at
  // https://account.microsoft.com/privacy/app-access for a personal account,
  // https://myapps.microsoft.com for a work or school one.
  async revoke() {},
};
