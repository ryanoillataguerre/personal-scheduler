// The calls to Google that sign a person in.
import { OAuth2Client } from 'google-auth-library';
import { redirectUri, type OAuthProvider } from '../auth/oauth.js';
import { config } from '../utils/env.js';

/** What Dayloop may do with a calendar. Deliberately narrow: see google/calendar.ts. */
export const CALENDAR_SCOPES = [
  'https://www.googleapis.com/auth/calendar.app.created', // create and manage Dayloop's own calendar
  'https://www.googleapis.com/auth/calendar.freebusy', // see when you are busy, not what the events are
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly', // list calendars to choose from
];

/** Who is signing in. */
const SIGN_IN_SCOPES = ['openid', 'email', 'profile'];

/** An OAuth client that is not signed in as anyone. */
export const oauthClient = (): OAuth2Client =>
  new OAuth2Client({
    clientId: config.googleClientId,
    clientSecret: config.googleClientSecret,
    redirectUri: redirectUri(),
  });

export const googleOAuth: OAuthProvider = {
  authUrl(state, consent) {
    return oauthClient().generateAuthUrl({
      access_type: 'offline',
      include_granted_scopes: true,
      scope: [...SIGN_IN_SCOPES, ...CALENDAR_SCOPES],
      state,
      ...(consent ? { prompt: 'consent' } : {}),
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
        id: payload.sub,
        email: payload.email.trim().toLowerCase(),
        emailVerified: payload.email_verified === true,
        name: payload.name ?? null,
      },
      tokens,
      calendarGranted: CALENDAR_SCOPES.every((s) => granted.has(s)),
    };
  },

  async revoke(token) {
    await oauthClient().revokeToken(token);
  },
};
