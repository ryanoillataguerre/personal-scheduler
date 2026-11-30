import { Request, Response } from 'express';
import PlanService from '../plan/service.js';
import { errorPassthrough } from '../utils/express.js';
import { withUserLock } from '../utils/lock.js';
import StateService from './service.js';

/**
 * A route handler for anything that changes the user's data: run the change,
 * replan, and answer with the fresh state, the same body as GET /state. The
 * answer does not wait for Google Calendar: events are written afterwards.
 *
 * The change runs under the user's lock, so it never lands in the middle of
 * a planning run for the same user.
 */
export const change = (
  fn: (req: Request, userId: string) => Promise<unknown>
) =>
  errorPassthrough(async (req: Request, res: Response) => {
    const userId = req.userId as string;
    await withUserLock(userId, () => fn(req, userId));
    await new PlanService().replan(userId, true);
    res.status(200).send({ data: await new StateService().get(userId) });
  });
