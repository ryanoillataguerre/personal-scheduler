// Sign-ins to other people's servers are encrypted before they are stored, so
// a copy of the database or of a backup is not enough to use them.
import crypto from 'node:crypto';
import { config } from './env.js';

const VERSION = 'v1';

/**
 * The key comes from SECRETS_KEY, or else from the Google client secret, which
 * every server has and which is not in the database. Changing whichever is
 * used makes what was stored unreadable: those accounts are connected again.
 */
const key = (): Buffer =>
  Buffer.from(
    crypto.hkdfSync(
      'sha256',
      config.secretsKey || config.googleClientSecret || 'dayloop-development',
      'dayloop',
      'calendar-sign-ins',
      32
    )
  );

export function encrypt(value: unknown): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([
    cipher.update(JSON.stringify(value), 'utf8'),
    cipher.final(),
  ]);
  return [VERSION, iv, cipher.getAuthTag(), data]
    .map((p) => (typeof p === 'string' ? p : p.toString('base64url')))
    .join('.');
}

/** Throws when it was stored under another key or has been changed since. */
export function decrypt<T>(stored: string): T {
  const [version, iv, tag, data] = stored.split('.');
  if (version !== VERSION || !iv || !tag || !data) {
    throw new Error('Not an encrypted value.');
  }
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key(),
    Buffer.from(iv, 'base64url'),
    { authTagLength: 16 }
  );
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  const text = Buffer.concat([
    decipher.update(Buffer.from(data, 'base64url')),
    decipher.final(),
  ]);
  return JSON.parse(text.toString('utf8')) as T;
}
