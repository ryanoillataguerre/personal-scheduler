import express, { Router } from 'express';
import { errorPassthrough, helperLimit } from '../utils/express.js';
import VoiceService from './service.js';

/**
 * POST /voice   a recording (audio/*) → { data: { text } }
 */
const router = Router();

router.post(
  '/',
  helperLimit,
  express.raw({ type: 'audio/*', limit: '10mb' }),
  errorPassthrough(async (req, res) => {
    res.status(200).send({
      data: { text: await new VoiceService().transcribe(req.body) },
    });
  })
);

export default router;
