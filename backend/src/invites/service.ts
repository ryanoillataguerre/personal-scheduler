import type { Invite } from '@prisma/client';
import { BadRequestError, NotFoundError } from '../utils/errors/index.js';
import dbClient, { Db } from '../utils/prisma.js';

/** An address the owner has allowed to make an account. */
export interface InviteDto {
  id: string;
  email: string;
  /** Epoch milliseconds. */
  createdAt: number;
  /** When they first signed in. Null while the invite is still waiting. */
  acceptedAt: number | null;
}

const toDto = (i: Invite): InviteDto => ({
  id: i.id,
  email: i.email,
  createdAt: i.createdAt.getTime(),
  acceptedAt: i.acceptedAt?.getTime() ?? null,
});

/** The invite list. It belongs to the server, not to one user. */
class InvitesService {
  constructor(private db: Db = dbClient) {}

  async list(): Promise<InviteDto[]> {
    const rows = await this.db.invite.findMany({
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(toDto);
  }

  /** `email` is already trimmed and lower-cased: see parseInvite. */
  async add(email: string): Promise<void> {
    if (await this.db.invite.findUnique({ where: { email } })) {
      throw new BadRequestError(`${email} is already on the list.`);
    }
    if (await this.db.user.findUnique({ where: { email } })) {
      throw new BadRequestError(`${email} already has an account.`);
    }
    await this.db.invite.create({ data: { email } });
  }

  /** Take back an invite nobody has used. Someone who has joined is removed as a member. */
  async remove(id: string): Promise<void> {
    const invite = await this.db.invite.findUnique({ where: { id } });
    if (!invite) throw new NotFoundError('No such invite.');
    if (invite.acceptedAt) {
      throw new BadRequestError(
        `${invite.email} has already joined. Remove them as a member instead.`
      );
    }
    await this.db.invite.delete({ where: { id } });
  }
}

export default InvitesService;
