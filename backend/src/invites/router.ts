import { Router, Request, Response } from 'express';
import {
  errorPassthrough,
  idParam,
  requireOwner,
  validId,
} from '../utils/express.js';
import InvitesService from './service.js';
import { parseInvite } from './validation.js';

/**
 * Who may join. Owner only. Every route answers the list as it now stands.
 *
 * GET    /invites        → { data: InviteDto[] }, waiting and accepted
 * POST   /invites        { email }
 * DELETE /invites/:id    waiting ones only
 */
const router = Router();

router.use(errorPassthrough(requireOwner));

const list = async (res: Response) =>
  res.status(200).send({ data: await new InvitesService().list() });

router.get(
  '/',
  errorPassthrough((_req: Request, res: Response) => list(res))
);

router.post(
  '/',
  errorPassthrough(async (req: Request, res: Response) => {
    await new InvitesService().add(parseInvite(req.body));
    await list(res);
  })
);

router.delete(
  '/:id',
  validId,
  errorPassthrough(async (req: Request, res: Response) => {
    await new InvitesService().remove(idParam(req));
    await list(res);
  })
);

export default router;
