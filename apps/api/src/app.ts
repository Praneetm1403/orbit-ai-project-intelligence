import express, { type Express } from 'express';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import type { Config } from './config/env';
import type { Db } from './lib/db';
import type { Logger } from './lib/logger';
import './lib/context';
import { authenticate } from './middleware/auth';
import { securityHeaders } from './middleware/headers';
import { apiNotFound, errorHandler } from './middleware/error-handler';
import { requestLogger } from './middleware/request-logger';
import { requireJsonBody } from './middleware/security';
import { webRouter } from './middleware/web';
import { createAiService } from './modules/ai/ai.service';
import type { LlmProvider } from './modules/ai/provider';
import { authRouter } from './modules/auth/auth.routes';
import { createAuthService } from './modules/auth/auth.service';
import { healthRouter } from './modules/health/health.routes';
import { orgsRouter } from './modules/orgs/orgs.routes';
import { createDependenciesService } from './modules/dependencies/dependencies.service';
import { createOrgsService } from './modules/orgs/orgs.service';
import { plannerRouter } from './modules/planner/planner.routes';
import { insightsRouter } from './modules/insights/insights.routes';
import { createInsightsService } from './modules/insights/insights.service';
import { createPlannerService } from './modules/planner/planner.service';
import { projectsRouter } from './modules/projects/projects.routes';
import { createProjectsService } from './modules/projects/projects.service';
import { createRisksService } from './modules/risks/risks.service';
import { createTasksService } from './modules/tasks/tasks.service';

export type AppDeps = {
  config: Config;
  db: Db;
  logger: Logger;
  /** Overrides the provider chosen by config (tests pass a scripted mock). */
  aiProvider?: LlmProvider | null;
  /** The built web app (apps/web/dist) to serve next to /api; production only. */
  webDir?: string;
};

/**
 * Builds the Express app without starting a server.
 * Dependencies are passed in, so tests can supply a test database or a fake one.
 *
 * Express 5 forwards errors from async handlers to the error handler automatically,
 * so route code can simply `throw`.
 *
 * Middleware order matters — each request passes through, top to bottom:
 *   request id + logging → security headers → compression → JSON-only check → body parser → cookies
 *   → /api: health (public, never touches sessions)
 *           → authenticate (reads session cookie, sets req.auth if valid)
 *           → feature routers → 404
 *   → the web app (production: files, and index.html for deep links) → error handler
 */
export function createApp({ config, db, logger, aiProvider, webDir }: AppDeps): Express {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1); // behind one proxy in production (Render), for correct client IPs

  app.use(requestLogger(logger));
  app.use(securityHeaders({ production: config.nodeEnv === 'production' }));
  // gzip text responses (JSON, JS, CSS, HTML) over 1 kB. Measured in docs/benchmarks.md: the
  // first page load went from 636 kB to about 230 kB, which matters most on slow phones.
  app.use(compression());
  app.use(requireJsonBody);
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  const api = express.Router();
  api.use('/health', healthRouter(db));

  const projects = createProjectsService(db);
  const risks = createRisksService(db);
  const ai =
    aiProvider === undefined
      ? createAiService(db, config.ai)
      : createAiService(db, config.ai, aiProvider);

  api.use(authenticate(db));
  api.use('/auth', authRouter(createAuthService(db, config), config));
  api.use(
    '/orgs',
    orgsRouter(createOrgsService(db), db, config, {
      '/': plannerRouter(createPlannerService(db, ai, projects), ai),
      '/projects': projectsRouter(
        projects,
        createTasksService(db),
        createDependenciesService(db),
        risks,
        db,
        [insightsRouter(createInsightsService(db, ai, risks))],
      ),
    }),
  );
  api.use(apiNotFound);

  app.use('/api', api);
  if (webDir) app.use(webRouter(webDir));
  app.use(errorHandler);

  return app;
}
