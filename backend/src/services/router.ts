import { Router } from 'express';
import authRouter, { signInRouter } from '../auth/router.js';
import backupsRouter from '../backups/router.js';
import blocksRouter from '../blocks/router.js';
import calendarsRouter from '../calendars/router.js';
import googleRouter from '../google/router.js';
import habitsRouter from '../habits/router.js';
import hoursRouter from '../hours/router.js';
import invitesRouter from '../invites/router.js';
import noticesRouter from '../notices/router.js';
import peopleRouter from '../people/router.js';
import planRouter from '../plan/router.js';
import readerRouter from '../reader/router.js';
import reviewRouter from '../review/router.js';
import settingsRouter from '../settings/router.js';
import stateRouter from '../state/router.js';
import tasksRouter from '../tasks/router.js';
import usersRouter from '../users/router.js';
import voiceRouter from '../voice/router.js';
import {
  errorPassthrough,
  requireUser,
  signInLimit,
  userLimit,
} from '../utils/express.js';

const baseRouter = Router();

// Signing in: the only routes here that answer without a session.
baseRouter.use('/auth/google', signInLimit, signInRouter);

// The gate. Everything mounted below this line needs a session, so a new
// router cannot be left open by forgetting to ask for one.
baseRouter.use(errorPassthrough(requireUser), userLimit);

baseRouter.use('/auth', authRouter);
baseRouter.use('/state', stateRouter);
baseRouter.use('/plan', planRouter);
baseRouter.use('/review', reviewRouter);
baseRouter.use('/read', readerRouter);
baseRouter.use('/voice', voiceRouter);
baseRouter.use('/calendars', calendarsRouter);
baseRouter.use('/tasks', tasksRouter);
baseRouter.use('/blocks', blocksRouter);
baseRouter.use('/habits', habitsRouter);
baseRouter.use('/hours', hoursRouter);
baseRouter.use('/people', peopleRouter);
baseRouter.use('/notices', noticesRouter);
baseRouter.use('/settings', settingsRouter);
baseRouter.use('/google', googleRouter);
baseRouter.use('/backups', backupsRouter);
baseRouter.use('/invites', invitesRouter);
baseRouter.use('/users', usersRouter);

export default baseRouter;
