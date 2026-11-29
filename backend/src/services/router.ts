import { Router } from 'express';
import backupsRouter from '../backups/router.js';
import blocksRouter from '../blocks/router.js';
import googleRouter from '../google/router.js';
import habitsRouter from '../habits/router.js';
import hoursRouter from '../hours/router.js';
import planRouter from '../plan/router.js';
import settingsRouter from '../settings/router.js';
import stateRouter from '../state/router.js';
import tasksRouter from '../tasks/router.js';

const baseRouter = Router();

baseRouter.use('/state', stateRouter);
baseRouter.use('/plan', planRouter);
baseRouter.use('/tasks', tasksRouter);
baseRouter.use('/blocks', blocksRouter);
baseRouter.use('/habits', habitsRouter);
baseRouter.use('/hours', hoursRouter);
baseRouter.use('/settings', settingsRouter);
baseRouter.use('/google', googleRouter);
baseRouter.use('/backups', backupsRouter);

export default baseRouter;
