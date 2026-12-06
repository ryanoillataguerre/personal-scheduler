import { BadRequestError } from '../utils/errors/index.js';
import { asRecord } from '../utils/validation.js';

/** The body of POST /auth/:provider/callback. */
export function parseCallback(body: unknown): {
  code: string;
  connect: boolean;
} {
  const b = asRecord(body);
  if (typeof b.code !== 'string' || b.code === '' || b.code.length > 2048) {
    throw new BadRequestError('Sign-in did not work. Try again.');
  }
  return { code: b.code, connect: b.connect === true };
}
