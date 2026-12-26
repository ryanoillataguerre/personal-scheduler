// The calls to Google that sign a person in. They sit behind GoogleOAuth so
// the tests can supply a fake and never talk to Google.
import { OAuth2Client, type Credentials } from 'google-auth-library';
import { config } from '../utils/env.js';

/** What Dayloop may do with a calendar. Deliberately narrow: see google/service.ts. */
export const CALENDAR_SCOPES = [
  'https://www.googleapis.com/auth/calendar.app.created', // create and manage Dayloop's own calendar
  'https://www.googleapis.com/auth/calendar.freebusy', // see when you are busy, not what the events are
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly', // list calendars to choose from
];

/**
 * What Dayloop may do with an account linked for its events. Reading them
 * would do for now. Writing to the calendar someone picks is planned, and
 * asking for it here saves connecting every account a second time.
 */
export const LINK_SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
];

/** Who is signing in. */
const SIGN_IN_SCOPES = ['openid', 'email', 'profile'];

/** Who Google says a person is, read from a verified ID token. */
export interface GoogleIdentity {
  /** Google's permanent id for the account. */
  sub: string;
  /** Trimmed and lower-cased. */
  email: string;
  emailVerified: boolean;
  name: string | null;
}

/** What one finished sign-in gives. */
export interface GoogleSignIn {
  identity: GoogleIdentity;
  tokens: Credentials;
  /** Whether all the calendar scopes were granted. People can untick them. */
  calendarGranted: boolean;
  /** Whether events can be read, as asked for when linking an account. */
  eventsGranted: boolean;
}

export interface GoogleOAuth {
  /**
   * The Google page to send a person to. `consent` makes Google show its
   * consent screen again, which is the only way to be sent a refresh token
   * after the first time.
   */
  authUrl(state: string, consent: boolean): string;
  /**
   * The Google page for linking a further account. It always asks which
   * account, and always shows consent, so there is a refresh token.
   */
  linkUrl(state: string): string;
  /** Trade the code Google sent back for tokens, and verify who it is. */
  exchange(code: string): Promise<GoogleSignIn>;
  /** Take back a grant. Works with an access token or a refresh token. */
  revoke(token: string): Promise<void>;
}

/** Whether the server has an OAuth client to sign people in with. */
export const oauthConfigured = (): boolean =>
  config.googleClientId !== '' && config.googleClientSecret !== '';

/** Where Google sends people back to. Must match the OAuth client's redirect URI. */
export const redirectUri = (): string => `${config.baseUrl}/oauth/callback`;

/** An OAuth client that is not signed in as anyone. */
export const oauthClient = (): OAuth2Client =>
  new OAuth2Client({
    clientId: config.googleClientId,
    clientSecret: config.googleClientSecret,
    redirectUri: redirectUri(),
  });

export const googleOAuth: GoogleOAuth = {
  authUrl(state, consent) {
    return oauthClient().generateAuthUrl({
      access_type: 'offline',
      include_granted_scopes: true,
      scope: [...SIGN_IN_SCOPES, ...CALENDAR_SCOPES],
      state,
      ...(consent ? { prompt: 'consent' } : {}),
    });
  },

  linkUrl(state) {
    return oauthClient().generateAuthUrl({
      access_type: 'offline',
      include_granted_scopes: true,
      scope: [...SIGN_IN_SCOPES, ...LINK_SCOPES],
      state,
      prompt: 'consent select_account',
    });
  },

  async exchange(code) {
    const client = oauthClient();
    const { tokens } = await client.getToken(code);
    if (!tokens.id_token) throw new Error('Google sent no ID token.');
    // Checks the signature, the issuer, the expiry, and that the token was
    // issued for this app and no other.
    const ticket = await client.verifyIdToken({
      idToken: tokens.id_token,
      audience: config.googleClientId,
    });
    const payload = ticket.getPayload();
    if (!payload?.sub || !payload.email) {
      throw new Error('The Google ID token names no account.');
    }
    const granted = new Set((tokens.scope ?? '').split(' '));
    return {
      identity: {
        sub: payload.sub,
        email: payload.email.trim().toLowerCase(),
        emailVerified: payload.email_verified === true,
        name: payload.name ?? null,
      },
      tokens,
      calendarGranted: CALENDAR_SCOPES.every((s) => granted.has(s)),
      eventsGranted: LINK_SCOPES.every((s) => granted.has(s)),
    };
  },

  async revoke(token) {
    await oauthClient().revokeToken(token);
  },
};
