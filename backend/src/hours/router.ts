import { Router } from 'express';
import { change } from '../state/change.js';
import { asRecord } from '../utils/validation.js';
import HoursService from './service.js';

/**
 * PUT /hours → { data: State }
 * PUT /hours/days/:date { type } → { data: State }. A null type is the usual hours.
 */
const router = Router();

router.put(
  '/',
  change((req, userId) => new HoursService().save(userId, req.body))
);

router.put(
  '/days/:date',
  change((req, userId) =>
    new HoursService().setDay(
      userId,
      String(req.params.date),
      asRecord(req.body).type ?? null
    )
  )
);

export default router;
