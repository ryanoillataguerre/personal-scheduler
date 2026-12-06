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
  /** From the app registration in Microsoft Entra. Optional: see README. */
  get microsoftClientId(): string {
    return process.env.MICROSOFT_CLIENT_ID || '';
  },
  get microsoftClientSecret(): string {
    return process.env.MICROSOFT_CLIENT_SECRET || '';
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
 *
 * People sign in with Google or Microsoft, so one of the two clients is
 * enough. Half of one, an id without its secret, is a mistake and is named.
 * With neither, Google's are named: it is the usual one.
 */
export const missingForSignIn = (): string[] => {
  const pairs = [
    [
      ['GOOGLE_CLIENT_ID', config.googleClientId],
      ['GOOGLE_CLIENT_SECRET', config.googleClientSecret],
    ],
    [
      ['MICROSOFT_CLIENT_ID', config.microsoftClientId],
      ['MICROSOFT_CLIENT_SECRET', config.microsoftClientSecret],
    ],
  ];
  const unset = (settings: string[][]) =>
    settings.filter(([, value]) => !value).map(([name]) => name);
  const half = pairs.filter((p) => unset(p).length === 1);
  const whole = pairs.filter((p) => unset(p).length === 0);
  const clients = half.length
    ? half.flatMap(unset)
    : whole.length
      ? []
      : unset(pairs[0]);
  return [...(config.ownerEmail ? [] : ['OWNER_EMAIL']), ...clients];
};
