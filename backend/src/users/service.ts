import { Prisma, User } from '@prisma/client';
import { DEFAULT_HOURS } from '../hours/hours.js';
import { config } from '../utils/env.js';
import dbClient, { Db, toJson } from '../utils/prisma.js';

// Resolved once per process. See ownerId().
let ownerIdPromise: Promise<string> | null = null;

class UsersService {
  constructor(private db: Db = dbClient) {}

  /** Add a user, with settings and the default working hours. */
  async create(
    input: {
      email?: string | null;
      displayName?: string | null;
      zone?: string;
    } = {}
  ): Promise<User> {
    return this.db.user.create({
      data: {
        email: input.email?.trim().toLowerCase() || null,
        displayName: input.displayName ?? null,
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
   * OWNER_EMAIL address if that is set and such a user exists, and otherwise
   * the earliest user. On a new database the owner is created here.
   */
  async ensureOwner(): Promise<string> {
    const email = config.ownerEmail;
    if (email) {
      const byEmail = await this.db.user.findUnique({ where: { email } });
      if (byEmail) return byEmail.id;
    }
    const first = await this.db.user.findFirst({
      orderBy: { createdAt: 'asc' },
    });
    if (!first) return (await this.create({ email })).id;
    // An owner created before OWNER_EMAIL was set takes the address now.
    if (email && !first.email) {
      await this.db.user.update({ where: { id: first.id }, data: { email } });
    }
    return first.id;
  }

  /** The owner's id, looked up once and then remembered. */
  ownerId(): Promise<string> {
    ownerIdPromise ??= this.ensureOwner().catch((e) => {
      ownerIdPromise = null; // let the next request try again
      throw e;
    });
    return ownerIdPromise;
  }

  async isOwner(userId: string): Promise<boolean> {
    return (await this.ownerId()) === userId;
  }

  /** Forget who the owner is, so it is looked up again. For tests. */
  static forgetOwner(): void {
    ownerIdPromise = null;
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
