// Shared by the integration tests, which run against a real Postgres.
//
// Every test makes its own user. Because all data is scoped to a user, tests
// cannot see each other's rows, and nothing needs wiping between them.
import type { AddressInfo } from 'node:net';
import { DateTime } from 'luxon';
import AuthService from '../auth/service.js';
import {
  CALENDAR_SCOPES,
  LINK_SCOPES,
  type GoogleOAuth,
  type GoogleSignIn,
} from '../google/oauth.js';
import type { Hours } from '../hours/hours.js';
import server from '../services/server.js';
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

/** Have cleanUp() delete a user that the code under test made. */
export const track = (userId: string): void => void made.push(userId);

/**
 * Sign a user in: a new session, and the header the web app would send for
 * it. `token` is the session token itself.
 */
export async function signIn(
  userId: string
): Promise<{ Authorization: string; token: string }> {
  const { token } = await new AuthService().createSession(userId, 'test');
  return { Authorization: `Bearer ${token}`, token };
}

export interface Api {
  /** Call the API as the web app would. Changes carry the X-Dayloop header. */
  call(
    method: string,
    path: string,
    opts?: { headers?: Record<string, string>; body?: unknown }
  ): Promise<{ status: number; body: any }>; // eslint-disable-line @typescript-eslint/no-explicit-any
  close(): Promise<void>;
}

/** The real server, listening on a free port for the length of a test file. */
export async function startApi(): Promise<Api> {
  const http = server();
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  return {
    async call(method, path, opts = {}) {
      const { Authorization, ...rest } = opts.headers ?? {};
      const res = await fetch(base + path, {
        method,
        headers: {
          ...(method === 'GET' ? {} : { 'X-Dayloop': '1' }),
          ...(opts.body === undefined
            ? {}
            : { 'Content-Type': 'application/json' }),
          ...(Authorization ? { Authorization } : {}),
          ...rest,
        },
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      });
      return { status: res.status, body: await res.json().catch(() => null) };
    },
    close: () =>
      new Promise<void>((resolve) => {
        http.close(() => resolve());
        http.closeAllConnections();
      }),
  };
}

/**
 * Google, for tests. Each person is registered under the `code` their
 * sign-in would come back with. Nothing here talks to Google.
 */
export class FakeGoogle implements GoogleOAuth {
  /** Every token handed back for revoking, in order. */
  revoked: string[] = [];
  private people = new Map<string, GoogleSignIn>();

  person(
    code: string,
    p: {
      email: string;
      sub?: string;
      name?: string | null;
      verified?: boolean;
      /** Whether they left the calendar boxes ticked. */
      calendar?: boolean;
      /** Whether Google sends a refresh token, as it does on first consent. */
      refresh?: boolean;
      /** Whether they allowed events to be read, when linking an account. */
      events?: boolean;
    }
  ): void {
    const calendar = p.calendar ?? true;
    this.people.set(code, {
      identity: {
        sub: p.sub ?? `sub-${p.email}`,
        email: p.email.trim().toLowerCase(),
        emailVerified: p.verified ?? true,
        name: p.name ?? null,
      },
      tokens: {
        access_token: `access-${code}`,
        id_token: `id-${code}`,
        scope: [
          'openid',
          'email',
          ...(calendar ? CALENDAR_SCOPES : []),
          ...(p.events ? LINK_SCOPES : []),
        ].join(' '),
        ...((p.refresh ?? true) ? { refresh_token: `refresh-${code}` } : {}),
      },
      calendarGranted: calendar,
      eventsGranted: p.events ?? false,
    });
  }

  authUrl(state: string, consent: boolean): string {
    return `https://accounts.google.test/auth?state=${state}&consent=${consent}`;
  }

  linkUrl(state: string): string {
    return `https://accounts.google.test/link?state=${state}`;
  }

  async exchange(code: string): Promise<GoogleSignIn> {
    const found = this.people.get(code);
    if (!found) throw new Error('invalid_grant');
    return structuredClone(found);
  }

  async revoke(token: string): Promise<void> {
    this.revoked.push(token);
  }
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
