// Who is asking: Google sign-in, and the sessions that remember it.
import type { User } from '@prisma/client';
import crypto from 'node:crypto';
import type { Credentials } from 'google-auth-library';
import {
  googleOAuth,
  type GoogleIdentity,
  type GoogleOAuth,
  type GoogleSignIn,
} from '../google/oauth.js';
import GoogleService from '../google/service.js';
import UsersService from '../users/service.js';
import { config } from '../utils/env.js';
import {
  BadRequestError,
  ForbiddenError,
  NotInvitedError,
} from '../utils/errors/index.js';
import logger from '../utils/logger.js';
import dbClient, { Db, withTx } from '../utils/prisma.js';
import type { SessionDto, SignInResult } from './types.js';

const HOUR = 3_600_000;
/** A session ends this long after it was last used. */
export const SESSION_MS = 30 * 24 * HOUR;
/**
 * A session in use is marked as seen, and given its full life again, at most
 * this often. So a normal request reads the session and writes nothing.
 */
export const TOUCH_MS = HOUR;

/** Only this is stored. A copy of the database cannot be used to sign in. */
export const hashToken = (token: string): string =>
  crypto.createHash('sha256').update(token).digest('hex');

class AuthService {
  constructor(
    private db: Db = dbClient,
    private google: GoogleOAuth = googleOAuth
  ) {}

  /**
   * Begin a sign-in: the Google page to go to, and a random `state` that the
   * web app keeps in a cookie and checks when Google sends the person back.
   */
  start(consent: boolean): { url: string; state: string } {
    const state = crypto.randomBytes(16).toString('hex');
    return { url: this.google.authUrl(state, consent), state };
  }

  /** Begin linking another Google account to the one signed in. */
  startLink(): { url: string; state: string } {
    const state = crypto.randomBytes(16).toString('hex');
    return { url: this.google.linkUrl(state), state };
  }

  /**
   * Finish a sign-in with the code Google sent back. Finds the account or
   * creates it, keeps the calendar tokens, and opens a session.
   *
   * `connect` is set when this sign-in was started from "Connect" in
   * Settings: it turns calendar use back on after a disconnect.
   */
  async signIn(
    code: string,
    opts: {
      connect?: boolean;
      userAgent?: string | null;
      /** The token of the session this browser had, if any. It is ended. */
      replaces?: string | null;
    } = {},
    now = Date.now()
  ): Promise<SignInResult> {
    let signIn: GoogleSignIn;
    try {
      signIn = await this.google.exchange(code);
    } catch (e) {
      // The message only. The error object holds the request, code included.
      logger.warn(`Google sign-in failed: ${(e as Error).message}`);
      throw new BadRequestError('Sign-in did not work. Try again.');
    }
    const { identity, tokens, calendarGranted } = signIn;

    if (!identity.emailVerified) {
      await this.revokeQuietly(tokens);
      throw new ForbiddenError(
        'Sign-in did not work with this Google account.'
      );
    }
    const user = await this.accountFor(identity);
    if (!user) {
      await this.revokeQuietly(tokens);
      throw new NotInvitedError(identity.email);
    }

    let calendarSync = user.calendarSync;
    if (opts.connect && calendarGranted && !calendarSync) {
      await this.db.user.update({
        where: { id: user.id },
        data: { calendarSync: true },
      });
      calendarSync = true;
    }
    const useCalendar = calendarGranted && calendarSync;
    const calendarConnected = useCalendar
      ? await new GoogleService(this.db).saveTokens(user.id, tokens)
      : false;

    const session = await this.createSession(user.id, opts.userAgent, now);
    // The browser's cookie is about to hold the new token, so the session it
    // held before can never be used again. Going through Google twice, for
    // consent or to connect the calendar, would otherwise leave one behind.
    if (opts.replaces) {
      await this.db.session.deleteMany({
        where: { tokenHash: hashToken(opts.replaces) },
      });
    }
    return {
      userId: user.id,
      ...session,
      calendarConnected,
      reconsent: useCalendar && !calendarConnected,
    };
  }

  /**
   * Whose account a Google identity signs in to, or null when there is none
   * and none may be made. In order:
   *
   * 1. The account with this Google id.
   * 2. An account with this email and no Google id yet: it takes the id.
   *    This is how the owner claims the data from before there was sign-in.
   * 3. A new account, for the owner's address or one on the invite list.
   */
  private async accountFor(identity: GoogleIdentity): Promise<User | null> {
    const { sub, email, name } = identity;
    const bySub = await this.db.user.findUnique({ where: { googleSub: sub } });
    if (bySub) return bySub;

    const byEmail = await this.db.user.findUnique({ where: { email } });
    if (byEmail) {
      // The address is already tied to a different Google account.
      if (byEmail.googleSub) return null;
      return this.db.user.update({
        where: { id: byEmail.id },
        data: { googleSub: sub, displayName: byEmail.displayName ?? name },
      });
    }

    const isOwner = email === config.ownerEmail;
    const invite = await this.db.invite.findUnique({ where: { email } });
    if (!isOwner && !invite) return null;

    const user = await withTx(this.db, async (tx) => {
      const created = await new UsersService(tx).create({
        email,
        displayName: name,
        googleSub: sub,
      });
      if (invite) {
        await tx.invite.update({
          where: { id: invite.id },
          data: { acceptedAt: new Date() },
        });
      }
      return created;
    });
    // The owner's account now exists, so who the owner is has changed.
    if (isOwner) UsersService.forgetOwner();
    return user;
  }

  /** Hand back a grant Google just issued to someone who was turned away. */
  private async revokeQuietly(tokens: Credentials): Promise<void> {
    const token = tokens.access_token ?? tokens.refresh_token;
    if (!token) return;
    try {
      await this.google.revoke(token);
    } catch (e) {
      logger.warn(`Revoking a Google grant failed: ${(e as Error).message}`);
    }
  }

  async createSession(
    userId: string,
    userAgent: string | null | undefined,
    now = Date.now()
  ): Promise<{ token: string; expiresAt: number }> {
    const token = crypto.randomBytes(32).toString('base64url');
    const expiresAt = now + SESSION_MS;
    await this.db.session.create({
      data: {
        userId,
        tokenHash: hashToken(token),
        userAgent: userAgent?.slice(0, 300) || null,
        createdAt: new Date(now),
        lastSeenAt: new Date(now),
        expiresAt: new Date(expiresAt),
      },
    });
    return { token, expiresAt };
  }

  /** The session a token belongs to, if it is still good. */
  async resolve(
    token: string,
    now = Date.now()
  ): Promise<{ userId: string; sessionId: string } | null> {
    const session = await this.db.session.findUnique({
      where: { tokenHash: hashToken(token) },
    });
    if (!session || session.expiresAt.getTime() <= now) return null;
    if (now - session.lastSeenAt.getTime() >= TOUCH_MS) {
      // updateMany, so a session signed out in the meantime is not an error.
      await this.db.session.updateMany({
        where: { id: session.id },
        data: {
          lastSeenAt: new Date(now),
          expiresAt: new Date(now + SESSION_MS),
        },
      });
    }
    return { userId: session.userId, sessionId: session.id };
  }

  async signOut(userId: string, sessionId: string): Promise<void> {
    await this.db.session.deleteMany({ where: { userId, id: sessionId } });
  }

  async signOutAll(userId: string): Promise<void> {
    await this.db.session.deleteMany({ where: { userId } });
  }

  async sessions(
    userId: string,
    currentId: string | undefined,
    now = Date.now()
  ): Promise<SessionDto[]> {
    const rows = await this.db.session.findMany({
      where: { userId, expiresAt: { gt: new Date(now) } },
      orderBy: { lastSeenAt: 'desc' },
    });
    return rows.map((s) => ({
      id: s.id,
      userAgent: s.userAgent,
      createdAt: s.createdAt.getTime(),
      lastSeenAt: s.lastSeenAt.getTime(),
      current: s.id === currentId,
    }));
  }

  /** Clear out sessions that have ended. Run by the background loop. */
  async deleteExpired(now = Date.now()): Promise<number> {
    const gone = await this.db.session.deleteMany({
      where: { expiresAt: { lte: new Date(now) } },
    });
    return gone.count;
  }
}

export default AuthService;
