import { Router, Request, Response } from 'express';
import PlanService from '../plan/service.js';
import { change } from '../state/change.js';
import { BadRequestError } from '../utils/errors/index.js';
import { errorPassthrough, requireUser } from '../utils/express.js';
import GoogleService from './service.js';

/**
 * Google Calendar sign-in. The web app serves these two under /oauth, the
 * address registered with Google, and passes them on to here.
 *
 * GET  /google/oauth/start      → redirects to Google
 * GET  /google/oauth/callback   → redirects to the Settings tab
 * POST /google/disconnect       → { data: State }
 */
const router = Router();

router.get(
  '/oauth/start',
  errorPassthrough(requireUser),
  errorPassthrough((req: Request, res: Response) => {
    if (!GoogleService.configured()) {
      throw new BadRequestError(
        'Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env, then restart.'
      );
    }
    res.redirect(new GoogleService().authUrl(req.userId as string));
  })
);

// No requireUser here: the `state` Google hands back says who signed in.
router.get(
  '/oauth/callback',
  errorPassthrough(async (req: Request, res: Response) => {
    if (req.query.error) {
      throw new BadRequestError(
        `Google sign-in was cancelled (${String(req.query.error)}). Go back and try again.`
      );
    }
    const userId = await new GoogleService().finishAuth(
      String(req.query.code ?? ''),
      String(req.query.state ?? '')
    );
    await new PlanService().replan(userId);
    res.redirect('/settings');
  })
);

router.post(
  '/disconnect',
  errorPassthrough(requireUser),
  change((_req, userId) => new GoogleService().disconnect(userId))
);

export default router;
