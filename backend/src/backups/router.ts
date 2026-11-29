import { Router, Request, Response } from 'express';
import StateService from '../state/service.js';
import {
  errorPassthrough,
  requireOwner,
  requireUser,
} from '../utils/express.js';
import BackupsService from './service.js';

/**
 * Backups are about the server, not one person's plan, so only the owner
 * may make one.
 *
 * POST /backups → { data: State }
 */
const router = Router();

router.use(errorPassthrough(requireUser));

router.post(
  '/',
  errorPassthrough(requireOwner),
  errorPassthrough(async (req: Request, res: Response) => {
    await new BackupsService().backupNow();
    res
      .status(200)
      .send({ data: await new StateService().get(req.userId as string) });
  })
);

export default router;
