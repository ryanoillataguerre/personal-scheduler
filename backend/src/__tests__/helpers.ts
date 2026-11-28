// Shared by the integration tests, which run against a real Postgres.
//
// Every test makes its own user. Because all data is scoped to a user, tests
// cannot see each other's rows, and nothing needs wiping between them.
import { DateTime } from 'luxon';
import type { Hours } from '../hours/hours.js';
import UsersService from '../users/service.js';
import dbClient, { toJson } from '../utils/prisma.js';

export const ZONE = 'America/Los_Angeles';

/** A local time in the test zone, as epoch milliseconds: at('2026-12-07T08:00'). */
export const at = (iso: string) =>
  DateTime.fromISO(iso, { zone: ZONE }).toMillis();

const made: string[] = [];

/** A new user in the test zone, with the given hours (or the default ones). */
export async function makeUser(hours?: Hours, email?: string): Promise<string> {
  const user = await new UsersService().create({ zone: ZONE, email });
  made.push(user.id);
  if (hours) {
    await dbClient.userSettings.update({
      where: { userId: user.id },
      data: { hours: toJson(hours) },
    });
  }
  return user.id;
}

let seq = 0;
/**
 * A task row with a known place in the queue: each one is "created" a
 * millisecond after the last, so ties never depend on the real clock.
 */
export async function addTask(
  userId: string,
  title: string,
  durationMin: number,
  minChunkMin = 30,
  priority = 2
): Promise<string> {
  const task = await dbClient.task.create({
    data: {
      userId,
      title,
      priority,
      durationMin,
      minChunkMin,
      createdAt: new Date(++seq),
    },
  });
  return task.id;
}

/** Delete the users this file made, and let the process exit. Call from after(). */
export async function cleanUp(): Promise<void> {
  await dbClient.user.deleteMany({ where: { id: { in: made } } });
  await dbClient.$disconnect();
}
