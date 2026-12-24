import { Router } from 'express';
import { change } from '../state/change.js';
import { BadRequestError } from '../utils/errors/index.js';
import { errorPassthrough } from '../utils/express.js';
import { asRecord } from '../utils/validation.js';
import PlanService from './service.js';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * POST /plan/replan  → { data: State }
 * POST /plan/preview { id?, task } → { data: PlanPreview }
 */
const router = Router();

// Nothing to change: the replan that follows every change is the point.
router.post(
  '/replan',
  change(async () => {})
);

// Reads like a change but saves nothing, so there is no replan after it.
router.post(
  '/preview',
  errorPassthrough(async (req, res) => {
    const { id, task } = asRecord(req.body);
    if (id !== undefined && !UUID.test(String(id))) {
      throw new BadRequestError('That is not a task.');
    }
    res.status(200).send({
      data: await new PlanService().preview(
        req.userId as string,
        task,
        id === undefined ? undefined : String(id)
      ),
    });
  })
);

export default router;
