import { Router } from 'express';
import { change } from '../state/change.js';
import { errorPassthrough } from '../utils/express.js';

/**
 * POST /plan/replan → { data: State }
 */
const router = Router();

// Nothing to change: the replan that follows every change is the point.
router.post(
  '/replan',
  change(async () => {})
);

export default router;
