export enum Environment {
  Production = 'production',
  Staging = 'staging',
  Local = 'local',
  Test = 'test',
}

export const isProduction = () =>
  process.env.ENVIRONMENT === Environment.Production;
export const isStaging = () => process.env.ENVIRONMENT === Environment.Staging;
export const isLocal = () => process.env.ENVIRONMENT === Environment.Local;
export const isTest = () => process.env.ENVIRONMENT === Environment.Test;

export const getEnv = () => {
  if (isProduction()) {
    return Environment.Production;
  }
  if (isStaging()) {
    return Environment.Staging;
  }
  if (isTest()) {
    return Environment.Test;
  }
  return Environment.Local;
};

/**
 * Settings that come from the environment. Each is read when it is used, not
 * when this file loads, so tests can set a variable before the code runs.
 */
export const config = {
  get port(): number {
    return process.env.PORT ? parseInt(process.env.PORT, 10) : 8080;
  },
  /** Minutes between background replans. */
  get tickMin(): number {
    return Number(process.env.TICK_MIN || 5);
  },
  /** Time zone a new user starts with. Each user can change their own. */
  get defaultZone(): string {
    return process.env.TZ || 'America/Los_Angeles';
  },
  /** The address the web app is opened at. Google sends people back here. */
  get baseUrl(): string {
    return (process.env.BASE_URL || 'http://localhost:8787').replace(/\/$/, '');
  },
  get googleClientId(): string {
    return process.env.GOOGLE_CLIENT_ID || '';
  },
  get googleClientSecret(): string {
    return process.env.GOOGLE_CLIENT_SECRET || '';
  },
  /** Name of the calendar Dayloop creates for its blocks. */
  get calendarName(): string {
    return process.env.CALENDAR_NAME || 'Dayloop';
  },
  /**
   * Email of the person who runs this server. This address may always sign
   * in, without an invite. See UsersService.ensureOwner.
   */
  get ownerEmail(): string | null {
    return process.env.OWNER_EMAIL?.trim().toLowerCase() || null;
  },
  /** What stored sign-ins are encrypted with. See utils/secrets.ts. */
  get secretsKey(): string {
    return process.env.SECRETS_KEY?.trim() || '';
  },
  /** Where iCloud's calendars are. Only tests change it. */
  get icloudUrl(): string {
    return process.env.ICLOUD_URL || 'https://caldav.icloud.com';
  },
  /** Where the voice container answers. Empty for no voice input. */
  get voiceUrl(): string {
    return (process.env.VOICE_URL || '').replace(/\/$/, '');
  },
  /** For reading lines the app's own rules cannot. Empty to do without. */
  get openRouterKey(): string {
    return process.env.OPENROUTER_API_KEY?.trim() || '';
  },
  /** Any OpenRouter model that keeps to a JSON schema and can skip reasoning. */
  get openRouterModel(): string {
    return (
      process.env.OPENROUTER_MODEL?.trim() ||
      'deepseek/deepseek-v4.1-flash-1214'
    );
  },
  /** Folder the database dumps are written to. */
  get backupDir(): string {
    return process.env.BACKUP_DIR || '/backups';
  },
  /** How many database dumps to keep. */
  get backupKeep(): number {
    return Math.max(1, Number(process.env.BACKUP_KEEP || 14));
  },
};

/**
 * The settings sign-in cannot work without, that are not set. Production
 * refuses to start while any is missing: nobody could ever sign in.
 */
export const missingForSignIn = (): string[] =>
  [
    ['OWNER_EMAIL', config.ownerEmail],
    ['GOOGLE_CLIENT_ID', config.googleClientId],
    ['GOOGLE_CLIENT_SECRET', config.googleClientSecret],
  ]
    .filter(([, value]) => !value)
    .map(([name]) => name as string);
