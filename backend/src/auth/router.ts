import { Router, Request, Response } from 'express';
import { oauthConfigured } from '../google/oauth.js';
import PlanService from '../plan/service.js';
import { BadRequestError } from '../utils/errors/index.js';
import { bearerToken, errorPassthrough } from '../utils/express.js';
import logger from '../utils/logger.js';
import AuthService from './service.js';
import { parseCallback } from './validation.js';

/**
 * Signing in. These two are the only routes, apart from the health check,
 * that answer without a session. The web app calls them from /oauth/start
 * and /oauth/callback, the address registered with Google.
 *
 * GET  /auth/google/start?consent=1  → { data: { url, state } }
 * POST /auth/google/callback  { code, connect? }
 *                                    → { data: { token, expiresAt, reconsent } }
 *                                      or 403 NotInvited, the email in details
 */
export const signInRouter = Router();

signInRouter.get(
  '/start',
  errorPassthrough((req: Request, res: Response) => {
    if (!oauthConfigured()) {
      throw new BadRequestError(
        'Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env, then restart.'
      );
    }
    const data = new AuthService().start(req.query.consent === '1');
    res.status(200).send({ data });
  })
);

signInRouter.post(
  '/callback',
  errorPassthrough(async (req: Request, res: Response) => {
    const { code, connect } = parseCallback(req.body);
    const { userId, token, expiresAt, calendarConnected, reconsent } =
      await new AuthService().signIn(code, {
        connect,
        userAgent: req.get('user-agent'),
        replaces: bearerToken(req),
      });
    if (calendarConnected) {
      // Pick up their calendar now. The answer does not wait for it.
      void new PlanService()
        .replan(userId)
        .catch((e) => logger.error(`Replan failed for user ${userId}:`, e));
    }
    res.status(200).send({ data: { token, expiresAt, reconsent } });
  })
);

/**
 * The signed-in person's sessions.
 *
 * POST /auth/signout       ends this session
 * POST /auth/signout-all   ends every session of this user
 * GET  /auth/sessions      → { data: SessionDto[] }
 */
const router = Router();

router.post(
  '/signout',
  errorPassthrough(async (req: Request, res: Response) => {
    await new AuthService().signOut(
      req.userId as string,
      req.sessionId as string
    );
    res.status(200).send({ data: { ok: true } });
  })
);

router.post(
  '/signout-all',
  errorPassthrough(async (req: Request, res: Response) => {
    await new AuthService().signOutAll(req.userId as string);
    res.status(200).send({ data: { ok: true } });
  })
);

router.get(
  '/sessions',
  errorPassthrough(async (req: Request, res: Response) => {
    const data = await new AuthService().sessions(
      req.userId as string,
      req.sessionId
    );
    res.status(200).send({ data });
  })
);

export default router;
