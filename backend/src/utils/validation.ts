import { BadRequestError } from './errors/index.js';

/** Read a whole number in a range from request input, or reject the request. */
export function int(
  v: unknown,
  name: string,
  min: number,
  max: number
): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new BadRequestError(
      `${name} must be a whole number from ${min} to ${max}.`
    );
  }
  return n;
}

/** A request body as a bag of unknown values. Anything else reads as empty. */
export const asRecord = (body: unknown): Record<string, unknown> =>
  body !== null && typeof body === 'object' && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : {};
