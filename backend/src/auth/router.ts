import { Router, Request, Response } from 'express';
import PlanService from '../plan/service.js';
import { BadRequestError } from '../utils/errors/index.js';
import { bearerToken, errorPassthrough } from '../utils/express.js';
import logger from '../utils/logger.js';
import { configured, PROVIDERS, type Provider } from './oauth.js';
import AuthService from './service.js';
import { parseCallback } from './validation.js';

/** What each provider's client is set from. */
const SETTINGS: Record<Provider, string> = {
  google: 'GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET',
  microsoft: 'MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET',
};

/**
 * Signing in, with one provider. Mounted at /auth/google and
 * /auth/microsoft. These, /auth/providers and the health check are the only
 * routes that answer without a session. The web app calls them from
 * /oauth/start and /oauth/callback, the address registered with both.
 *
 * GET  /auth/:provider/start?consent=1  → { data: { url, state } }
 * POST /auth/:provider/callback  { code, connect? }
 *                                       → { data: { token, expiresAt, reconsent } }
 *                                         or 403 NotInvited, the email in details
 *                                         or 403 WrongProvider, the account's
 *                                         provider in details
 */
export const signInRouter = (provider: Provider): Router => {
  const router = Router();

  router.get(
    '/start',
    errorPassthrough((req: Request, res: Response) => {
      if (!configured(provider)) {
        throw new BadRequestError(
          `Set ${SETTINGS[provider]} in .env, then restart.`
        );
      }
      const data = new AuthService().start(req.query.consent === '1', provider);
      res.status(200).send({ data });
    })
  );

  router.post(
    '/callback',
    errorPassthrough(async (req: Request, res: Response) => {
      const { code, connect } = parseCallback(req.body);
      const { userId, token, expiresAt, calendarConnected, reconsent } =
        await new AuthService().signIn(code, {
          provider,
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

  return router;
};

/**
 * Which ways in this server offers, for the sign-in page to show a button
 * for each.
 *
 * GET /auth/providers  → { data: { google: boolean, microsoft: boolean } }
 */
export const providersRoute = (_req: Request, res: Response): void => {
  const data = Object.fromEntries(PROVIDERS.map((p) => [p, configured(p)]));
  res.status(200).send({ data });
};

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
