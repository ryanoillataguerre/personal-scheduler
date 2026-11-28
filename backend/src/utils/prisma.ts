import { Prisma, PrismaClient } from '@prisma/client';
import logger from './logger.js';

// One client, and so one connection pool, for the whole process.
const dbClient = new PrismaClient({
  log: [
    {
      emit: 'event',
      level: 'error',
    },
    {
      emit: 'event',
      level: 'warn',
    },
  ],
});

// Handle connection errors
dbClient.$on('error', (e) => {
  logger.error('Prisma client error:', e);
});

dbClient.$on('warn', (e) => {
  logger.warn('Prisma client warning:', e);
});

// Note: Graceful shutdown is handled by the api-service shutdown handler.
// Do NOT add signal handlers here as they will race with the service shutdown.

/**
 * What services run their queries on: the shared client, or a transaction
 * opened on it. A service is built with one or the other, so the same method
 * works alone and as a step inside a larger change.
 */
export type Db = Prisma.TransactionClient;

/**
 * Run `fn` as one all-or-nothing change. Given a transaction that is already
 * open, `fn` joins it instead of starting another.
 */
export const withTx = <T>(
  db: Db,
  fn: (tx: Db) => Promise<T>,
  options?: { maxWait?: number; timeout?: number }
): Promise<T> => {
  const root = db as PrismaClient;
  return typeof root.$transaction === 'function'
    ? root.$transaction(fn, options)
    : fn(db);
};

/** Hand a plain object to a Json column. */
export const toJson = (value: unknown) => value as Prisma.InputJsonValue;

export default dbClient;
