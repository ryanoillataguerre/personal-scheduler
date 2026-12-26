import { Router, Request, Response } from 'express';
import { oauthConfigured } from '../google/oauth.js';
import AuthService from '../auth/service.js';
import { parseCallback } from '../auth/validation.js';
import PlanService from '../plan/service.js';
import StateService from '../state/service.js';
import { BadRequestError } from '../utils/errors/index.js';
import { errorPassthrough } from '../utils/express.js';
import { asRecord } from '../utils/validation.js';
import CalendarsService from './service.js';

/**
 * The calendars that are read. Adding a Google account goes through
 * /oauth/start?link=1 in the web app, which calls the first two.
 *
 * GET    /calendars/google/start       → { data: { url, state } }
 * POST   /calendars/google { code }    → { data: State }
 * POST   /calendars/icloud { email, password } → { data: State }
 * PUT    /calendars/:id { use }        → { data: State }
 * DELETE /calendars/accounts/:id       → { data: State }
 */
const router = Router();

/**
 * Like `change`, but not under the user's lock: these talk to other people's
 * servers, and a tap on Done should not wait for that.
 */
const slowChange = (fn: (req: Request, userId: string) => Promise<unknown>) =>
  errorPassthrough(async (req: Request, res: Response) => {
    const userId = req.userId as string;
    await fn(req, userId);
    await new PlanService().replan(userId, true);
    res.status(200).send({ data: await new StateService().get(userId) });
  });

router.get(
  '/google/start',
  errorPassthrough((_req: Request, res: Response) => {
    if (!oauthConfigured()) {
      throw new BadRequestError('Google is not set up on this server.');
    }
    res.status(200).send({ data: new AuthService().startLink() });
  })
);

router.post(
  '/google',
  slowChange((req, userId) =>
    new CalendarsService().linkGoogle(userId, parseCallback(req.body).code)
  )
);

router.post(
  '/icloud',
  slowChange((req, userId) => {
    const { email, password } = asRecord(req.body);
    return new CalendarsService().linkIcloud(userId, email, password);
  })
);

router.put(
  '/:id',
  slowChange((req, userId) =>
    new CalendarsService().setUse(
      userId,
      String(req.params.id),
      asRecord(req.body).use
    )
  )
);

router.delete(
  '/accounts/:id',
  slowChange((req, userId) =>
    new CalendarsService().remove(userId, String(req.params.id))
  )
);

export default router;
