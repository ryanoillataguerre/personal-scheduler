import { Router } from 'express';
import { change } from '../state/change.js';
import {
  errorPassthrough,
  idParam,
  requireUser,
  validId,
} from '../utils/express.js';
import BlocksService from './service.js';
import { parseDone, parseSkip } from './validation.js';

/**
 * Every route answers { data: State }.
 *
 * POST /blocks/:id/done   { minutes?, moreMin? }
 * POST /blocks/:id/skip   { until? }
 * POST /blocks/:id/undo
 */
const router = Router();

router.use(errorPassthrough(requireUser));

router.post(
  '/:id/done',
  validId,
  change((req, userId) =>
    new BlocksService().complete(
      userId,
      idParam(req),
      Date.now(),
      parseDone(req.body)
    )
  )
);

router.post(
  '/:id/skip',
  validId,
  change((req, userId) =>
    new BlocksService().skip(
      userId,
      idParam(req),
      Date.now(),
      parseSkip(req.body)
    )
  )
);

router.post(
  '/:id/undo',
  validId,
  change((req, userId) => new BlocksService().undo(userId, idParam(req)))
);

export default router;
