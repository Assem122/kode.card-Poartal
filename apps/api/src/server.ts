/**
 * API ENTRY POINT — starts the HTTP server and shuts it down cleanly.
 *
 * On SIGINT/SIGTERM (Ctrl+C, `docker compose stop`) the server stops accepting new connections,
 * lets the ones in flight finish, then exits. Crashes that escape every handler are logged at
 * `fatal` before the process exits, so the reason is never lost.
 */
import { app } from './app.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';

const server = app.listen(env.PORT, env.HOST, () => logger.info({ host: env.HOST, port: env.PORT, logLevel: env.LOG_LEVEL }, 'API listening'));

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    logger.info({ signal }, 'API stopping');
    server.close(() => {
      logger.info({ signal }, 'API stopped');
      process.exit(0);
    });
  });
}

process.on('unhandledRejection', (reason) => {
  logger.error({ err: reason }, 'Unhandled promise rejection');
});

process.on('uncaughtException', (error) => {
  logger.fatal({ err: error }, 'Uncaught exception — the API will exit');
  process.exit(1);
});
