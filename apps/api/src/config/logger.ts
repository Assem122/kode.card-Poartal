/**
 * LOGGING — one Pino logger for the whole API.
 *
 * Why Pino: it writes one JSON object per line, very fast, which Docker, Loki, ELK or any log tool
 * can search by field (`requestId`, `module`, `userId`, …) instead of by grepping free text.
 *
 * How to use it:
 *   import { createModuleLogger } from '../../config/logger.js';
 *   const log = createModuleLogger('requests');
 *   log.info({ requestId: 12, userId: 3 }, 'Request submitted to HR');
 *
 * Inside a route handler prefer `req.log` (added by pino-http): it already carries the request id,
 * so every line written while serving one HTTP call can be found together.
 *
 * Levels, quietest last: fatal > error > warn > info > debug > trace. Set LOG_LEVEL in .env.
 * Set LOG_PRETTY=true in development for coloured, human-readable lines instead of JSON.
 */
import pino from 'pino';
import { env } from './env.js';

export const logger = pino({
  level: env.LOG_LEVEL,
  // Every line says which service wrote it, so the API's and the worker's logs can share one sink.
  base: { service: 'kode-card-portal-api', env: env.NODE_ENV },
  timestamp: pino.stdTimeFunctions.isoTime,
  // Levels as words ("info") rather than numbers (30): easier to read and to filter on.
  formatters: { level: (label) => ({ level: label }) },
  // Secrets must never reach a log file. Any of these paths is replaced with "[REDACTED]".
  redact: {
    paths: [
      'req.headers.cookie',
      'req.headers.authorization',
      'req.headers["x-csrf-token"]',
      'req.headers["x-internal-key"]',
      'res.headers["set-cookie"]',
      'password',
      'passwordHash',
      '*.password',
      '*.passwordHash',
      'csrfToken',
      'SESSION_SECRET',
    ],
    censor: '[REDACTED]',
  },
  ...(env.LOG_PRETTY
    ? { transport: { target: 'pino-pretty', options: { colorize: true, translateTime: 'SYS:HH:MM:ss', ignore: 'pid,hostname,service,env' } } }
    : {}),
});

/** A child logger that stamps every line with the module that wrote it, e.g. `module: "auth"`. */
export function createModuleLogger(module: string) {
  return logger.child({ module });
}
