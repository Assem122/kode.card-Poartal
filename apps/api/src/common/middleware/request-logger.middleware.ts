/**
 * REQUEST LOGGING — one Pino line per HTTP call, plus a `req.log` every handler can write to.
 *
 * What it does, in order:
 *   1. Gives the call a request id: the caller's X-Request-Id if it sent one (Caddy/nginx can), or
 *      a fresh UUID. The id is echoed back in the X-Request-Id response header and in every error
 *      body, so a person can quote it and support can find the exact log lines.
 *   2. Attaches `req.log`, a Pino child logger already stamped with that id.
 *   3. When the response finishes, writes one summary line: method, path, status, duration.
 *      2xx/3xx are `info`, 4xx are `warn`, 5xx are `error`.
 *
 * Health checks are not logged: Docker calls them every few seconds and they would drown everything.
 */
import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { pinoHttp } from 'pino-http';
import { logger } from '../../config/logger.js';

const QUIET_PATHS = new Set(['/health', '/healthz', '/readyz']);

export const requestLogger = pinoHttp<IncomingMessage, ServerResponse, never>({
  logger,
  // Reuse an upstream id when it looks sane, otherwise make one. Capped so a caller cannot flood logs.
  genReqId: (req: IncomingMessage, res: ServerResponse) => {
    const incoming = req.headers['x-request-id']?.toString().slice(0, 100);
    const id = incoming && /^[\w.-]+$/.test(incoming) ? incoming : randomUUID();
    res.setHeader('X-Request-Id', id);
    return id;
  },
  autoLogging: { ignore: (req) => QUIET_PATHS.has((req.url ?? '').split('?')[0] ?? '') },
  customLogLevel: (_req, res, error) => {
    if (error || res.statusCode >= 500) return 'error';
    if (res.statusCode >= 400) return 'warn';
    return 'info';
  },
  customSuccessMessage: (req, res, responseTime) => `${req.method} ${req.url} → ${res.statusCode} (${Math.round(responseTime)} ms)`,
  customErrorMessage: (req, res) => `${req.method} ${req.url} → ${res.statusCode} failed`,
  // Keep the summary line small: the full headers are noise and may hold cookies.
  serializers: {
    req: (req: { id: string; method: string; url: string; remoteAddress?: string }) => ({ id: req.id, method: req.method, url: req.url, ip: req.remoteAddress }),
    res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
  },
});
