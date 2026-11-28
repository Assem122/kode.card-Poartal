/**
 * `req.id` is the request id set by the request logger (pino-http). pino-http types it loosely
 * (string | number | object); ours is always a string, so it is narrowed here once for the whole app.
 */
declare module 'express-serve-static-core' {
  interface Request {
    id: string;
  }
}

export {};
