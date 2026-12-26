import { Router } from 'express';
import { change } from '../state/change.js';
import { errorPassthrough, idParam, validId } from '../utils/express.js';
import TasksService from './service.js';

/**
 * Every route answers { data: State }.
 *
 * POST   /tasks
 * POST   /tasks/many        { tasks } all of them, or none
 * PATCH  /tasks/:id
 * DELETE /tasks/:id
 * POST   /tasks/:id/done
 * POST   /tasks/:id/log     { minutes }
 * POST   /tasks/:id/reopen
 * POST   /tasks/:id/retry   { smaller } keep trying one that keeps slipping
 */
const router = Router();

router.post(
  '/',
  change((req, userId) => new TasksService().create(userId, req.body))
);

router.post(
  '/many',
  change((req, userId) => new TasksService().createMany(userId, req.body))
);

router.patch(
  '/:id',
  validId,
  change((req, userId) =>
    new TasksService().update(userId, idParam(req), req.body)
  )
);

router.delete(
  '/:id',
  validId,
  change((req, userId) => new TasksService().delete(userId, idParam(req)))
);

router.post(
  '/:id/done',
  validId,
  change((req, userId) => new TasksService().finish(userId, idParam(req)))
);

router.post(
  '/:id/log',
  validId,
  change((req, userId) =>
    new TasksService().log(userId, idParam(req), req.body)
  )
);

router.post(
  '/:id/retry',
  validId,
  change((req, userId) =>
    new TasksService().retry(userId, idParam(req), req.body)
  )
);

router.post(
  '/:id/reopen',
  validId,
  change((req, userId) => new TasksService().reopen(userId, idParam(req)))
);

export default router;
