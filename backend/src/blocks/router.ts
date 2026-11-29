import { Router } from 'express';
import { change } from '../state/change.js';
import {
  errorPassthrough,
  idParam,
  requireUser,
  validId,
} from '../utils/express.js';
import BlocksService from './service.js';

/**
 * Every route answers { data: State }.
 *
 * POST /blocks/:id/done
 * POST /blocks/:id/skip
 * POST /blocks/:id/undo
 */
const router = Router();

router.use(errorPassthrough(requireUser));

router.post(
  '/:id/done',
  validId,
  change((req, userId) => new BlocksService().complete(userId, idParam(req)))
);

router.post(
  '/:id/skip',
  validId,
  change((req, userId) => new BlocksService().skip(userId, idParam(req)))
);

router.post(
  '/:id/undo',
  validId,
  change((req, userId) => new BlocksService().undo(userId, idParam(req)))
);

export default router;
