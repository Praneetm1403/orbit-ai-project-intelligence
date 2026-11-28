import { pino, type Logger } from 'pino';
import type { Config } from '../config/env';

/**
 * Structured JSON logs (one JSON object per line) so they can be searched and filtered
 * in any log tool. In development they are pretty-printed for humans.
 *
 * `redact` removes secrets even if some code accidentally logs a whole request or object.
 */
export function createLogger(config: Pick<Config, 'logLevel' | 'nodeEnv'>): Logger {
  return pino({
    level: config.logLevel,
    redact: {
      paths: [
        'req.headers.cookie',
        'req.headers.authorization',
        'res.headers["set-cookie"]',
        '*.password',
        '*.passwordHash',
        '*.token',
        '*.apiKey',
      ],
      censor: '[REDACTED]',
    },
    ...(config.nodeEnv === 'development'
      ? { transport: { target: 'pino-pretty', options: { translateTime: 'HH:MM:ss' } } }
      : {}),
  });
}

export type { Logger };
