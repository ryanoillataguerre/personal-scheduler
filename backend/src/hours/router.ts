import { Router } from 'express';
import { change } from '../state/change.js';
import { errorPassthrough, requireUser } from '../utils/express.js';
import HoursService from './service.js';

/**
 * PUT /hours → { data: State }
 */
const router = Router();

router.use(errorPassthrough(requireUser));

router.put(
  '/',
  change((req, userId) => new HoursService().save(userId, req.body))
);

export default router;
