import { Router } from 'express';
import { change } from '../state/change.js';
import GoogleService from './service.js';

/**
 * Connecting a calendar is part of signing in: see auth/router.ts.
 *
 * POST /google/disconnect       → { data: State }
 */
const router = Router();

router.post(
  '/disconnect',
  change((_req, userId) => new GoogleService().disconnect(userId))
);

export default router;
