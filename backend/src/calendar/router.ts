import { Router } from 'express';
import { change } from '../state/change.js';
import CalendarService from './service.js';

/**
 * Connecting a calendar is part of signing in: see auth/router.ts.
 *
 * POST /calendar/disconnect       → { data: State }
 */
const router = Router();

router.post(
  '/disconnect',
  change((_req, userId) => new CalendarService().disconnect(userId))
);

export default router;
