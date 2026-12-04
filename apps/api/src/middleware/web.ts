import { existsSync } from 'node:fs';
import path from 'node:path';
import express, { type RequestHandler, type Router } from 'express';

/**
 * Serves the built React app (apps/web/dist) from the API's own origin, so in production
 * the browser talks to one server: no CORS, and the session cookie stays first-party
 * (docs/architecture.md §12).
 *
 * - Files under /assets have content hashes in their names, so browsers may cache them
 *   forever (`immutable`). A new release has new names.
 * - index.html must never be cached, or a browser would keep asking for old asset names
 *   after a release.
 * - Any other GET that wants HTML (a deep link such as /w/acme/projects/…) gets index.html,
 *   and React Router shows the right page. /api is never handled here.
 */
export function webRouter(webDir: string): Router {
  const indexFile = path.join(webDir, 'index.html');
  if (!existsSync(indexFile)) {
    throw new Error(`The web build was not found at ${indexFile}. Run "npm run build" first.`);
  }

  const router = express.Router();
  router.use(
    '/assets',
    express.static(path.join(webDir, 'assets'), {
      immutable: true,
      maxAge: '1y',
      index: false,
    }),
    // A missing asset is a plain 404, never index.html (a script tag would choke on HTML).
    (_req, res) => {
      res.status(404).end();
    },
  );
  router.use(
    express.static(webDir, {
      index: false,
      maxAge: '1h',
      setHeaders: (res, file) => {
        if (file.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
      },
    }),
  );
  router.use(spaFallback(indexFile));
  return router;
}

function spaFallback(indexFile: string): RequestHandler {
  return (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (req.path === '/api' || req.path.startsWith('/api/')) return next();
    if (!req.accepts('html')) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(indexFile);
  };
}
