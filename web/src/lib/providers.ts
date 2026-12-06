// Where people sign in, and so where their calendar is. The backend's list is
// in backend/src/auth/oauth.ts.

export const PROVIDERS = ['google', 'microsoft'] as const;
export type Provider = (typeof PROVIDERS)[number];

export const isProvider = (value: unknown): value is Provider =>
  PROVIDERS.includes(value as Provider);

/** How each is named to people: who you sign in with, and your calendar there. */
export const NAMES: Record<Provider, { account: string; calendar: string }> = {
  google: { account: 'Google', calendar: 'Google Calendar' },
  microsoft: { account: 'Microsoft', calendar: 'Outlook Calendar' },
};

/** Where to begin signing in with a provider, or connecting its calendar. */
export const startPath = (
  provider: Provider,
  opts: { connect?: boolean; consent?: boolean } = {}
): string => {
  const query = new URLSearchParams({ provider });
  if (opts.connect) query.set('connect', '1');
  if (opts.consent) query.set('consent', '1');
  return `/oauth/start?${query}`;
};
