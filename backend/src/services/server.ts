import express, { Request, Response } from 'express';
import http from 'http';
import router from './router.js';
import { NotFoundError } from '../utils/errors/index.js';
import {
  errorHandler,
  errorPassthrough,
  requireDayloopHeader,
} from '../utils/express.js';

const app = express();
app.disable('x-powered-by');

// Answered before anything else, so a health check never waits on the database.
app.get(
  '/healthcheck',
  errorPassthrough((_: Request, res: Response) => res.sendStatus(200))
);

// Routes
app.use(requireDayloopHeader);
app.use(
  '/',
  express.json({
    limit: '200kb',
  }),
  router
);
app.use(
  errorPassthrough((req: Request) => {
    throw new NotFoundError(`Nothing at ${req.method} ${req.path}.`);
  })
);

// Fallback error handler
app.use(errorHandler);

const server = () => {
  const httpServer = http.createServer(app);
  return httpServer;
};

export default server;
