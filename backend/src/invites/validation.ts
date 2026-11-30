import { BadRequestError } from '../utils/errors/index.js';
import { asRecord } from '../utils/validation.js';

/** An address is always stored and compared trimmed and in lower case. */
export const normalizeEmail = (email: string): string =>
  email.trim().toLowerCase();

/** The body of POST /invites: { email }. */
export function parseInvite(body: unknown): string {
  const raw = asRecord(body).email;
  const email = typeof raw === 'string' ? normalizeEmail(raw) : '';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new BadRequestError('Enter an email address, like sam@example.com.');
  }
  return email;
}
