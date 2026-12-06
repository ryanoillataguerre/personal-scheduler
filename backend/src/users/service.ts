import { Prisma, User } from '@prisma/client';
import type { OAuthProvider } from '../auth/oauth.js';
import CalendarService from '../calendar/service.js';
import { googleOAuth } from '../google/oauth.js';
import { DEFAULT_HOURS } from '../hours/hours.js';
import { microsoftOAuth } from '../microsoft/oauth.js';
import { config } from '../utils/env.js';
import { ForbiddenError, NotFoundError } from '../utils/errors/index.js';
import logger from '../utils/logger.js';
import dbClient, { Db, toJson, withTx } from '../utils/prisma.js';

// Remembered once found. See ownerId().
let ownerIdPromise: Promise<string | null> | null = null;

/** An account, as the owner sees it in Settings. */
export interface MemberDto {
  id: string;
  email: string | null;
  displayName: string | null;
  isOwner: boolean;
  /** Epoch milliseconds. */
  joinedAt: number;
  /** When any of their browsers was last used. Null if none is signed in. */
  lastSeenAt: number | null;
}

class UsersService {
  constructor(
    private db: Db = dbClient,
    private google: OAuthProvider = googleOAuth,
    private microsoft: OAuthProvider = microsoftOAuth
  ) {}

  /** Add a user, with settings and the default working hours. */
  async create(
    input: {
      email?: string | null;
      displayName?: string | null;
      googleSub?: string | null;
      microsoftId?: string | null;
      zone?: string;
    } = {}
  ): Promise<User> {
    return this.db.user.create({
      data: {
        email: input.email?.trim().toLowerCase() || null,
        displayName: input.displayName ?? null,
        googleSub: input.googleSub ?? null,
        microsoftId: input.microsoftId ?? null,
        settings: {
          create: {
            zone: input.zone ?? config.defaultZone,
            hours: toJson(DEFAULT_HOURS),
          },
        },
      },
    });
  }

  /**
   * The owner is the person who runs this server. They are the user with the
   * OWNER_EMAIL address if such a user exists, and otherwise the earliest
   * user. Null on a new database: the owner's account is made when the
   * OWNER_EMAIL address first signs in.
   */
  async ensureOwner(): Promise<string | null> {
    const email = config.ownerEmail;
    if (email) {
      const byEmail = await this.db.user.findUnique({ where: { email } });
      if (byEmail) return byEmail.id;
    }
    const first = await this.db.user.findFirst({
      orderBy: { createdAt: 'asc' },
    });
    if (!first) return null;
    // An owner from before there was sign-in has no Google id, and may have no
    // address or an old one. They take OWNER_EMAIL now, and signing in with
    // that address then claims the account. Without this, the owner would
    // land on a new, empty account, and the old address could claim the data.
    // An account that has signed in is never touched: it belongs to its
    // Google or Microsoft id.
    if (
      email &&
      !first.googleSub &&
      !first.microsoftId &&
      first.email !== email
    ) {
      await this.db.user.update({ where: { id: first.id }, data: { email } });
    }
    return first.id;
  }

  /** The owner's id, remembered once there is one. */
  ownerId(): Promise<string | null> {
    if (!ownerIdPromise) {
      // Kept only when it finds an owner. Otherwise the next call looks again.
      const forget = () => {
        if (ownerIdPromise === lookup) ownerIdPromise = null;
      };
      const lookup: Promise<string | null> = this.ensureOwner().then(
        (id) => {
          if (id === null) forget();
          return id;
        },
        (e) => {
          forget();
          throw e;
        }
      );
      ownerIdPromise = lookup;
    }
    return ownerIdPromise;
  }

  async isOwner(userId: string): Promise<boolean> {
    return (await this.ownerId()) === userId;
  }

  /** Forget who the owner is, so it is looked up again. */
  static forgetOwner(): void {
    ownerIdPromise = null;
  }

  /** Every account, oldest first. For the owner. */
  async list(): Promise<MemberDto[]> {
    const ownerId = await this.ownerId();
    const users = await this.db.user.findMany({
      orderBy: { createdAt: 'asc' },
      include: {
        sessions: {
          orderBy: { lastSeenAt: 'desc' },
          take: 1,
          select: { lastSeenAt: true },
        },
      },
    });
    return users.map((u) => ({
      id: u.id,
      email: u.email,
      displayName: u.displayName,
      isOwner: u.id === ownerId,
      joinedAt: u.createdAt.getTime(),
      lastSeenAt: u.sessions[0]?.lastSeenAt.getTime() ?? null,
    }));
  }

  /**
   * Delete an account and everything in it. Dayloop's grant is handed back
   * first, where the provider has a way to and as far as that works. The
   * calendar Dayloop made stays in their Google or Microsoft account. Their
   * invite goes too, so coming back needs a new one. The owner's account
   * cannot be deleted. Call it under the user's lock, so it does not land in
   * the middle of a planning run.
   */
  async remove(userId: string): Promise<void> {
    const user = await this.db.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundError('No such account.');
    if (await this.isOwner(userId)) {
      throw new ForbiddenError(
        "The owner's account cannot be deleted from the app."
      );
    }
    const grant = await new CalendarService(this.db).grant(userId);
    if (grant) {
      try {
        await this[grant.provider].revoke(grant.token);
      } catch (e) {
        logger.warn(
          `Revoking a ${grant.provider} grant failed: ${(e as Error).message}`
        );
      }
    }
    await withTx(this.db, async (tx) => {
      // Every other table hangs off the user and goes with it.
      await tx.user.delete({ where: { id: userId } });
      if (user.email) {
        await tx.invite.deleteMany({ where: { email: user.email } });
      }
    });
    CalendarService.forget(userId);
  }

  /**
   * Users the background planner has something to do for: open work, an
   * active habit, a block still on the plan, or a calendar event waiting to
   * be deleted.
   */
  async idsWithWork(): Promise<string[]> {
    const where: Prisma.UserWhereInput = {
      OR: [
        { tasks: { some: { status: 'Open' } } },
        { habits: { some: { active: true, deletedAt: null } } },
        { plannedBlocks: { some: { status: 'Planned' } } },
        { pendingEventDeletes: { some: {} } },
      ],
    };
    const users = await this.db.user.findMany({
      where,
      select: { id: true },
      orderBy: { createdAt: 'asc' },
    });
    return users.map((u) => u.id);
  }
}

export default UsersService;
