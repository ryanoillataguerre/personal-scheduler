import { Request, Response, Router } from 'express';
import { errorPassthrough, helperLimit } from '../utils/express.js';
import { asRecord } from '../utils/validation.js';
import NoticesService from './service.js';

/**
 * Each answers { data: { publicKey, devices } }.
 *
 * GET    /notices
 * POST   /notices/devices   { endpoint, keys: { p256dh, auth } }
 * DELETE /notices/devices   { endpoint }
 * POST   /notices/test
 */
const router = Router();

const answer = (fn?: (req: Request, userId: string) => Promise<void>) =>
  errorPassthrough(async (req: Request, res: Response) => {
    const userId = req.userId as string;
    const notices = new NoticesService();
    await fn?.(req, userId);
    const { publicKey } = await notices.keys();
    res.status(200).send({
      data: { publicKey, devices: await notices.devices(userId) },
    });
  });

router.get('/', answer());

router.post(
  '/devices',
  answer((req, userId) =>
    new NoticesService().add(userId, req.body, req.get('user-agent'))
  )
);

router.delete(
  '/devices',
  answer((req, userId) =>
    new NoticesService().remove(userId, asRecord(req.body).endpoint)
  )
);

router.post(
  '/test',
  helperLimit,
  answer((_req, userId) => new NoticesService().test(userId))
);

export default router;
