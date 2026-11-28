import { Router } from 'express';
import type { ReadinessResponse } from '@orbit/shared';
import { pingDatabase, type Db } from '../../lib/db';

/**
 * Liveness: "is the process running?" — never touches dependencies, so a database outage
 * does not make the platform restart a healthy process.
 * Readiness: "can this instance serve traffic right now?" — checks the database.
 */
export function healthRouter(db: Pick<Db, '$queryRaw'>): Router {
  const router = Router();

  router.get('/live', (_req, res) => {
    res.json({ status: 'ok' });
  });

  router.get('/ready', async (req, res) => {
    try {
      await pingDatabase(db);
      const body: ReadinessResponse = { status: 'ok', checks: { database: 'ok' } };
      res.json(body);
    } catch (err) {
      req.log.warn({ err }, 'readiness check failed: database');
      const body: ReadinessResponse = {
        status: 'unavailable',
        checks: { database: 'unavailable' },
      };
      res.status(503).json(body);
    }
  });

  return router;
}
