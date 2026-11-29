import { Router } from 'express';
import { change } from '../state/change.js';
import {
  errorPassthrough,
  idParam,
  requireUser,
  validId,
} from '../utils/express.js';
import HabitsService from './service.js';

/**
 * Every route answers { data: State }.
 *
 * POST   /habits
 * PATCH  /habits/:id
 * DELETE /habits/:id
 * POST   /habits/:id/log     { minutes }
 * POST   /habits/:id/pause
 * POST   /habits/:id/resume
 */
const router = Router();

router.use(errorPassthrough(requireUser));

router.post(
  '/',
  change((req, userId) => new HabitsService().create(userId, req.body))
);

router.patch(
  '/:id',
  validId,
  change((req, userId) =>
    new HabitsService().update(userId, idParam(req), req.body)
  )
);

router.delete(
  '/:id',
  validId,
  change((req, userId) => new HabitsService().delete(userId, idParam(req)))
);

router.post(
  '/:id/log',
  validId,
  change((req, userId) =>
    new HabitsService().log(userId, idParam(req), req.body)
  )
);

router.post(
  '/:id/pause',
  validId,
  change((req, userId) =>
    new HabitsService().setActive(userId, idParam(req), false)
  )
);

router.post(
  '/:id/resume',
  validId,
  change((req, userId) =>
    new HabitsService().setActive(userId, idParam(req), true)
  )
);

export default router;
