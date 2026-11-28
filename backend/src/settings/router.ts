import { Router } from 'express';
import { change } from '../state/change.js';
import { errorPassthrough, requireUser } from '../utils/express.js';
import SettingsService from './service.js';

/**
 * PUT /settings → { data: State }
 */
const router = Router();

router.use(errorPassthrough(requireUser));

router.put(
  '/',
  change((req, userId) => new SettingsService().update(userId, req.body))
);

export default router;
