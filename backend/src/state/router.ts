import { Router, Request, Response } from 'express';
import { errorPassthrough, requireUser } from '../utils/express.js';
import StateService from './service.js';

/**
 * GET /state → { data: State }
 */
const router = Router();

router.get(
  '/',
  errorPassthrough(requireUser),
  errorPassthrough(async (req: Request, res: Response) => {
    const state = await new StateService().get(req.userId as string);
    res.status(200).send({ data: state });
  })
);

export default router;
