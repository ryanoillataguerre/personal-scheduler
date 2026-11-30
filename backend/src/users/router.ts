import { Router, Request, Response } from 'express';
import {
  errorPassthrough,
  idParam,
  requireOwner,
  validId,
} from '../utils/express.js';
import { withUserLock } from '../utils/lock.js';
import UsersService from './service.js';

const remove = (users: UsersService, id: string) =>
  withUserLock(id, () => users.remove(id));

/**
 * Accounts.
 *
 * DELETE /users/me     delete my account and all my data → { data: { ok } }
 *
 * Owner only:
 * GET    /users        → { data: MemberDto[] }
 * DELETE /users/:id    remove a member and all their data → { data: MemberDto[] }
 */
const router = Router();

// Before /:id, which would read "me" as an id.
router.delete(
  '/me',
  errorPassthrough(async (req: Request, res: Response) => {
    await remove(new UsersService(), req.userId as string);
    res.status(200).send({ data: { ok: true } });
  })
);

router.use(errorPassthrough(requireOwner));

router.get(
  '/',
  errorPassthrough(async (_req: Request, res: Response) => {
    res.status(200).send({ data: await new UsersService().list() });
  })
);

router.delete(
  '/:id',
  validId,
  errorPassthrough(async (req: Request, res: Response) => {
    const users = new UsersService();
    await remove(users, idParam(req));
    res.status(200).send({ data: await users.list() });
  })
);

export default router;
