import { Request, Response, Router } from 'express';
import { change } from '../state/change.js';
import { errorPassthrough, idParam, validId } from '../utils/express.js';
import { asRecord } from '../utils/validation.js';
import PeopleService from './service.js';

/**
 * Everything answers { data: State } but the slots.
 *
 * POST   /people               { name, times, weeks, sessionMin }
 * POST   /people/place         { week } 0 for this week, 1 for the next
 * PUT    /people/times/:id     { at, minutes } move, within the same week
 * DELETE /people/times/:id     it was cancelled
 * PATCH  /people/:id
 * DELETE /people/:id
 * POST   /people/:id/seen
 * POST   /people/:id/times     { at, minutes }
 * GET    /people/:id/slots?move=<time id> → { data: { start, end }[] }
 */
const router = Router();

router.post(
  '/',
  change((req, userId) => new PeopleService().create(userId, req.body))
);

router.post(
  '/place',
  change((req, userId) =>
    new PeopleService().place(userId, asRecord(req.body).week)
  )
);

router.put(
  '/times/:id',
  validId,
  change((req, userId) =>
    new PeopleService().move(userId, idParam(req), req.body)
  )
);

router.delete(
  '/times/:id',
  validId,
  change((req, userId) => new PeopleService().cancel(userId, idParam(req)))
);

router.patch(
  '/:id',
  validId,
  change((req, userId) =>
    new PeopleService().update(userId, idParam(req), req.body)
  )
);

router.delete(
  '/:id',
  validId,
  change((req, userId) => new PeopleService().remove(userId, idParam(req)))
);

router.post(
  '/:id/seen',
  validId,
  change((req, userId) => new PeopleService().seen(userId, idParam(req)))
);

router.post(
  '/:id/times',
  validId,
  change((req, userId) =>
    new PeopleService().keep(userId, idParam(req), req.body)
  )
);

router.get(
  '/:id/slots',
  validId,
  errorPassthrough(async (req: Request, res: Response) => {
    const move = req.query.move ? String(req.query.move) : undefined;
    const data = await new PeopleService().slots(
      req.userId as string,
      idParam(req),
      move
    );
    res.status(200).send({ data });
  })
);

export default router;
