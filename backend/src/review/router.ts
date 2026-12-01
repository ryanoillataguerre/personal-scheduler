import { Router, Request, Response } from 'express';
import { errorPassthrough } from '../utils/express.js';
import ReviewService from './service.js';

/**
 * GET /review → { data: Review }
 */
const router = Router();

router.get(
  '/',
  errorPassthrough(async (req: Request, res: Response) => {
    const review = await new ReviewService().get(req.userId as string);
    res.status(200).send({ data: review });
  })
);

export default router;
