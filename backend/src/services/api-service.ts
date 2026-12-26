import {
  Environment,
  config,
  getEnv,
  isProduction,
  missingForSignIn,
} from '../utils/env.js';
import server from './server.js';
import logger from '../utils/logger.js';
import dbClient from '../utils/prisma.js';
import AuthService from '../auth/service.js';
import NoticesService from '../notices/service.js';
import PlanService from '../plan/service.js';
import UsersService from '../users/service.js';

if (getEnv() === Environment.Local) {
  // A .env file next to package.json, for running outside Docker.
  try {
    process.loadEnvFile();
  } catch {
    // No .env file: the environment already has what is needed.
  }
}

const httpServer = server();
let ticker: NodeJS.Timeout | undefined;

// Docker stops a container with SIGTERM and kills it 10 seconds later. Node
// ignores SIGTERM when it is the container's main process, so without this
// every stop and redeploy waits out the 10 seconds and ends in a kill. Finish
// requests in flight, disconnect from the database, then exit.
let stopping = false;
const gracefulShutdown = (signal: string, exitCode = 0) => {
  if (stopping) return;
  stopping = true;
  logger.info(`${signal} received. Starting graceful shutdown...`);
  clearInterval(ticker);

  const finish = async () => {
    try {
      await dbClient.$disconnect();
      logger.info('Database disconnected');
    } catch (error) {
      logger.error('Error during graceful shutdown:', error);
      exitCode = 1;
    }
    logger.info('Graceful shutdown completed');
    process.exit(exitCode);
  };

  httpServer.close(() => void finish());
  // A request that is still running after 5 seconds does not hold up the exit.
  setTimeout(() => void finish(), 5000).unref();
};

// Register shutdown handlers
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// Handle uncaught errors
process.on('uncaughtException', (error) => {
  logger.error('Uncaught exception:', error);
  gracefulShutdown('UNCAUGHT_EXCEPTION', 1);
});

process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled rejection:', reason);
  gracefulShutdown('UNHANDLED_REJECTION', 1);
});

// Initialize api service
(async () => {
  try {
    logger.info('Initializing api service...');

    const missing = missingForSignIn();
    if (missing.length && isProduction()) {
      throw new Error(
        `Set ${missing.join(', ')} and start again. Without ${
          missing.length > 1 ? 'them' : 'it'
        } nobody can sign in.`
      );
    }

    // An owner from before there was sign-in takes the OWNER_EMAIL address,
    // so that signing in with it lands on their data.
    await new UsersService().ensureOwner();

    // Start REST API
    const port = config.port;
    httpServer.listen(port, '0.0.0.0', () => {
      logger.info(`api-service listening on port ${port}...`);
    });

    // The heartbeat: pick up new calendar events and sweep missed blocks, for
    // every user who has something planned. Sessions that have ended are
    // cleared out on the way. Once now, then on every tick.
    const plan = new PlanService();
    const auth = new AuthService();
    const notices = new NoticesService();
    // A slow calendar server can make a round outlast the wait for the next.
    let busy = false;
    const tick = async () => {
      if (busy) return;
      busy = true;
      await auth
        .deleteExpired()
        .catch((e) => logger.error('Clearing ended sessions failed:', e));
      await plan.replanAll().catch((e) => logger.error('Replan failed:', e));
      // After the replan, so that they speak of the plan as it now is.
      await notices
        .sendAll()
        .catch((e) => logger.error('Sending notifications failed:', e));
      busy = false;
    };
    void tick();
    ticker = setInterval(tick, config.tickMin * 60_000);
  } catch (error) {
    logger.error('Failed to initialize service:', error);
    process.exit(1);
  }
})();
