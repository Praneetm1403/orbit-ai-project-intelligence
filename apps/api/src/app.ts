import express, { type Express } from 'express';
import type { Db } from './lib/db';
import type { Logger } from './lib/logger';
import { requestLogger } from './middleware/request-logger';
import { apiNotFound, errorHandler } from './middleware/error-handler';
import { healthRouter } from './modules/health/health.routes';

export type AppDeps = {
  db: Db;
  logger: Logger;
};

/**
 * Builds the Express app without starting a server.
 * Dependencies are passed in, so tests can supply a test database or a fake one.
 *
 * Express 5 forwards errors from async handlers to the error handler automatically,
 * so route code can simply `throw`.
 */
export function createApp({ db, logger }: AppDeps): Express {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1); // behind one proxy in production (Render), for correct client IPs

  app.use(requestLogger(logger));
  app.use(express.json({ limit: '100kb' }));

  const api = express.Router();
  api.use('/health', healthRouter(db));
  api.use(apiNotFound);

  app.use('/api', api);
  app.use(errorHandler);

  return app;
}
