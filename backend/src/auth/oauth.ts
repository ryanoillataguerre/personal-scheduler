// What signing in with Google and signing in with Microsoft have in common.
// Each provider's own calls are in google/oauth.ts and microsoft/oauth.ts,
// behind OAuthProvider, so the tests can supply a fake and never leave home.
import { config } from '../utils/env.js';

export const PROVIDERS = ['google', 'microsoft'] as const;
/** Where a person signs in, and so where their calendar is. */
export type Provider = (typeof PROVIDERS)[number];

export const isProvider = (value: unknown): value is Provider =>
  PROVIDERS.includes(value as Provider);

/** As people know them. */
export const PROVIDER_NAMES: Record<Provider, string> = {
  google: 'Google',
  microsoft: 'Microsoft',
};

/** Whether the server has an OAuth client for this provider. */
export const configured = (provider: Provider): boolean =>
  provider === 'google'
    ? config.googleClientId !== '' && config.googleClientSecret !== ''
    : config.microsoftClientId !== '' && config.microsoftClientSecret !== '';

/**
 * Where both providers send people back to. Must match the redirect URI
 * registered with each. The web app tells the two apart by its `oauth` cookie.
 */
export const redirectUri = (): string => `${config.baseUrl}/oauth/callback`;

/** OAuth tokens, as stored. Google's own type has the same fields. */
export interface Tokens {
  access_token?: string | null;
  refresh_token?: string | null;
  /** When the access token ends, epoch milliseconds. */
  expiry_date?: number | null;
  id_token?: string | null;
  scope?: string;
  token_type?: string | null;
}

/** Who a provider says a person is, read from a checked ID token. */
export interface Identity {
  /** The provider's permanent id for the account. Email can change; this cannot. */
  id: string;
  /** Trimmed and lower-cased. */
  email: string;
  /** Whether the provider vouches that the address is theirs. */
  emailVerified: boolean;
  name: string | null;
}

/** What one finished sign-in gives. */
export interface SignIn {
  identity: Identity;
  tokens: Tokens;
  /** Whether calendar access was granted. Google lets people untick it. */
  calendarGranted: boolean;
}

export interface OAuthProvider {
  /**
   * The provider's page to send a person to. `consent` makes it show its
   * consent screen again, which is the only way to be sent a refresh token
   * after the first time.
   */
  authUrl(state: string, consent: boolean): string;
  /** Trade the code the provider sent back for tokens, and check who it is. */
  exchange(code: string): Promise<SignIn>;
  /** Take back a grant, where the provider has a way to. */
  revoke(token: string): Promise<void>;
}
