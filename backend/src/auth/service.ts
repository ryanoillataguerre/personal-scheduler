// Who is asking: signing in with Google or Microsoft, and the sessions that
// remember it.
import type { User } from '@prisma/client';
import crypto from 'node:crypto';
import CalendarService from '../calendar/service.js';
import { googleOAuth } from '../google/oauth.js';
import { microsoftOAuth } from '../microsoft/oauth.js';
import UsersService from '../users/service.js';
import { config } from '../utils/env.js';
import {
  BadRequestError,
  ForbiddenError,
  NotInvitedError,
  WrongProviderError,
} from '../utils/errors/index.js';
import logger from '../utils/logger.js';
import dbClient, { Db, withTx } from '../utils/prisma.js';
import {
  PROVIDER_NAMES,
  type Identity,
  type OAuthProvider,
  type Provider,
  type SignIn,
  type Tokens,
} from './oauth.js';
import type { SessionDto, SignInResult } from './types.js';

/** A provider's id for an account, as the column that holds it. */
const idColumn = (provider: Provider, id: string) =>
  provider === 'google' ? { googleSub: id } : { microsoftId: id };

/** The provider an account signs in with, or null before it has signed in at all. */
const signsInWith = (user: User): Provider | null =>
  user.microsoftId ? 'microsoft' : user.googleSub ? 'google' : null;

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
  private oauth: Record<Provider, OAuthProvider>;

  constructor(
    private db: Db = dbClient,
    google: OAuthProvider = googleOAuth,
    microsoft: OAuthProvider = microsoftOAuth
  ) {
    this.oauth = { google, microsoft };
  }

  /**
   * Begin a sign-in: the provider's page to go to, and a random `state` that
   * the web app keeps in a cookie and checks when the person is sent back.
   */
  start(
    consent: boolean,
    provider: Provider = 'google'
  ): { url: string; state: string } {
    const state = crypto.randomBytes(16).toString('hex');
    return { url: this.oauth[provider].authUrl(state, consent), state };
  }

  /**
   * Finish a sign-in with the code the provider sent back. Finds the account
   * or creates it, keeps the calendar tokens, and opens a session.
   *
   * `connect` is set when this sign-in was started from "Connect" in
   * Settings: it turns calendar use back on after a disconnect.
   */
  async signIn(
    code: string,
    opts: {
      /** Google unless said otherwise. */
      provider?: Provider;
      connect?: boolean;
      userAgent?: string | null;
      /** The token of the session this browser had, if any. It is ended. */
      replaces?: string | null;
    } = {},
    now = Date.now()
  ): Promise<SignInResult> {
    const provider = opts.provider ?? 'google';
    const name = PROVIDER_NAMES[provider];
    let signIn: SignIn;
    try {
      signIn = await this.oauth[provider].exchange(code);
    } catch (e) {
      // The message only. The error object holds the request, code included.
      logger.warn(`${name} sign-in failed: ${(e as Error).message}`);
      throw new BadRequestError('Sign-in did not work. Try again.');
    }
    const { identity, tokens, calendarGranted } = signIn;
    /** Hand back the grant, then say no. */
    const refuse = async (error: Error): Promise<Error> => {
      await this.revokeQuietly(provider, tokens);
      return error;
    };

    if (!identity.emailVerified) {
      if (provider === 'microsoft') {
        logger.warn(
          'A Microsoft sign-in came without a verified address. If it was a work or school account, check that the app registration sends the xms_edov claim (README).'
        );
      }
      throw await refuse(
        new ForbiddenError(`Sign-in did not work with this ${name} account.`)
      );
    }
    const user = await this.accountFor(provider, identity);
    if (!user) throw await refuse(new NotInvitedError(identity.email));
    if (typeof user === 'string') {
      throw await refuse(new WrongProviderError(user));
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
      ? await new CalendarService(this.db).saveTokens(user.id, tokens)
      : false;

    const session = await this.createSession(user.id, opts.userAgent, now);
    // The browser's cookie is about to hold the new token, so the session it
    // held before can never be used again. Going through the provider twice,
    // for consent or to connect the calendar, would otherwise leave one behind.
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
   * Whose account an identity signs in to. In order:
   *
   * 1. The account with this provider's id.
   * 2. An account with this email:
   *    - one that signs in with the other provider is not this person's way
   *      in, and the answer is that provider, to tell them so;
   *    - one with this provider and another id is someone else's: null;
   *    - one that has never signed in takes the id. This is how the owner
   *      claims the data from before there was sign-in. Its calendar access,
   *      if any, is Google's, from then: Microsoft drops it.
   * 3. A new account, for the owner's address or one on the invite list.
   *
   * Null when there is none and none may be made.
   */
  private async accountFor(
    provider: Provider,
    identity: Identity
  ): Promise<User | Provider | null> {
    const { id, email, name } = identity;
    const byId = await this.db.user.findUnique({
      where: idColumn(provider, id),
    });
    if (byId) return byId;

    const byEmail = await this.db.user.findUnique({ where: { email } });
    if (byEmail) {
      const theirs = signsInWith(byEmail);
      if (theirs && theirs !== provider) return theirs;
      if (theirs) return null; // tied to a different account at this provider
      return withTx(this.db, async (tx) => {
        if (provider !== 'google') {
          await new CalendarService(tx).dropAccess(byEmail.id);
        }
        return tx.user.update({
          where: { id: byEmail.id },
          data: {
            ...idColumn(provider, id),
            displayName: byEmail.displayName ?? name,
          },
        });
      });
    }

    const isOwner = email === config.ownerEmail;
    const invite = await this.db.invite.findUnique({ where: { email } });
    if (!isOwner && !invite) return null;

    const user = await withTx(this.db, async (tx) => {
      const created = await new UsersService(tx).create({
        email,
        displayName: name,
        ...idColumn(provider, id),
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

  /** Hand back a grant just issued to someone who was turned away. */
  private async revokeQuietly(
    provider: Provider,
    tokens: Tokens
  ): Promise<void> {
    const token = tokens.access_token ?? tokens.refresh_token;
    if (!token) return;
    try {
      await this.oauth[provider].revoke(token);
    } catch (e) {
      logger.warn(
        `Revoking a ${PROVIDER_NAMES[provider]} grant failed: ${(e as Error).message}`
      );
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
