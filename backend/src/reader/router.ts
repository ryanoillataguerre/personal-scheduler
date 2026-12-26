import { Router } from 'express';
import { errorPassthrough, helperLimit } from '../utils/express.js';
import { asRecord } from '../utils/validation.js';
import ReaderService from './service.js';

/**
 * POST /read        { text } → { data: ReadFacts }
 * POST /read/many   { text } → { data: FoundTask[] }
 */
const router = Router();

router.post(
  '/',
  helperLimit,
  errorPassthrough(async (req, res) => {
    res.status(200).send({
      data: await new ReaderService().read(
        req.userId as string,
        asRecord(req.body).text
      ),
    });
  })
);

router.post(
  '/many',
  helperLimit,
  errorPassthrough(async (req, res) => {
    res.status(200).send({
      data: await new ReaderService().readMany(
        req.userId as string,
        asRecord(req.body).text
      ),
    });
  })
);

export default router;
