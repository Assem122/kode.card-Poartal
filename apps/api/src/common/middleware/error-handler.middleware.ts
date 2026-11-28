/**
 * ERROR HANDLER — the last middleware in the chain. Whatever went wrong, the browser receives the
 * standard error body from common/responses/error-response.ts, never a stack trace or HTML page.
 *
 * Express 5 forwards both `throw` and rejected promises from async handlers to this function, so
 * controllers do not need try/catch blocks.
 *
 * Order of checks, most specific first:
 *   1. AppError            — an error we threw on purpose; its code and status are already known.
 *   2. ZodError            — input validation failed; we list each bad field in `details`.
 *   3. MulterError         — the photo upload was too big or malformed.
 *   4. body-parser errors  — the JSON body could not be read, or was too large.
 *   5. Prisma error codes  — a database rule was broken (duplicate, missing row, bad relation).
 *   6. anything else       — a real bug: logged in full, answered with a generic 500.
 */
import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import multer from 'multer';
import { AppError } from '../errors/app-error.js';
import { formatZodIssues, sendError, type ErrorCode } from '../responses/error-response.js';
import { logger } from '../../config/logger.js';

/** Prisma error codes we can explain to a person. Anything else is treated as a bug. */
const PRISMA_ERRORS: Record<string, ErrorCode> = {
  P2002: 'DUPLICATE_RECORD', // unique constraint failed
  P2025: 'RECORD_NOT_FOUND', // record to update/delete does not exist
  P2003: 'RELATION_INVALID', // foreign key points at nothing
};

export const errorHandler: ErrorRequestHandler = (error: unknown, req, res, next) => {
  // Headers already sent (for example a file stream broke half-way): let Express close the socket.
  if (res.headersSent) return next(error);
  const requestId = req.id;
  const log = req.log ?? logger;

  if (error instanceof AppError) {
    // Expected problems are warnings, not errors: the API did its job by refusing.
    log.warn({ code: error.code, status: error.status, requestId }, error.message);
    return sendError(res, error.code, { message: error.message, ...(error.details ? { details: error.details } : {}), requestId });
  }

  if (error instanceof ZodError) {
    const details = formatZodIssues(error);
    log.warn({ code: 'VALIDATION_ERROR', details, requestId }, 'Request validation failed');
    // The first problem doubles as the headline, so a screen that shows one line still says what to fix.
    return sendError(res, 'VALIDATION_ERROR', { message: details[0]?.message, details, requestId });
  }

  if (error instanceof multer.MulterError) {
    const code: ErrorCode = error.code === 'LIMIT_FILE_SIZE' ? 'UPLOAD_TOO_LARGE' : 'UPLOAD_INVALID';
    log.warn({ code, multerCode: error.code, requestId }, 'Upload rejected');
    return sendError(res, code, { requestId });
  }

  // body-parser marks its own errors with a `type` field.
  if (error && typeof error === 'object' && 'type' in error) {
    if (error.type === 'entity.parse.failed') return sendError(res, 'INVALID_JSON', { requestId });
    if (error.type === 'entity.too.large') return sendError(res, 'UPLOAD_TOO_LARGE', { requestId });
  }

  if (error && typeof error === 'object' && 'code' in error) {
    const mapped = PRISMA_ERRORS[String(error.code)];
    if (mapped) {
      log.warn({ code: mapped, prismaCode: error.code, requestId }, 'Database rule rejected the request');
      return sendError(res, mapped, { requestId });
    }
  }

  // Unknown: log everything (stack included) so it can be fixed, but tell the person nothing internal.
  log.error({ err: error, requestId }, 'Unhandled request error');
  return sendError(res, 'INTERNAL_ERROR', { requestId });
};

/** Any /api address that no route answered. Placed just before the error handler. */
export const notFoundHandler: RequestHandler = (req, res) => {
  sendError(res, 'NOT_FOUND', { requestId: req.id });
};
