import { fileURLToPath } from 'node:url';
import { createApp } from './app';
import { ConfigError, loadConfig } from './config/env';
import { createDb } from './lib/db';
import { createLogger } from './lib/logger';

function main(): void {
  let config;
  try {
    config = loadConfig();
  } catch (err) {
    if (err instanceof ConfigError) {
      process.stderr.write(`${err.message}\n`);
      process.exit(1);
    }
    throw err;
  }

  const logger = createLogger(config);
  const db = createDb(config.databaseUrl);
  // In production the API also serves the web build. dist/server.js → ../../web/dist.
  const webDir =
    config.webDistDir ??
    (config.nodeEnv === 'production'
      ? fileURLToPath(new URL('../../web/dist', import.meta.url))
      : undefined);
  const app = createApp({ config, db, logger, webDir });

  const server = app.listen(config.port, () => {
    logger.info({ port: config.port, env: config.nodeEnv }, 'api listening');
  });

  // Graceful shutdown: stop accepting connections, let in-flight requests finish,
  // then close the database pool. Hosting platforms send SIGTERM before stopping a process.
  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'shutting down');
    const forceExit = setTimeout(() => process.exit(1), 10_000).unref();
    server.close(() => {
      void db.$disconnect().finally(() => {
        clearTimeout(forceExit);
        process.exit(0);
      });
    });
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main();
