/**
 * AppError — the error every service and controller throws when something expected goes wrong.
 *
 *   throw new AppError('REQUEST_NOT_FOUND');                          // default message from the catalogue
 *   throw new AppError('PHOTO_REQUIRED', `${name} has no staff photo.`); // a more specific message
 *
 * The HTTP status is looked up in ERROR_CATALOG, so a call site can never pair a code with the
 * wrong status. The error-handler middleware turns it into the standard JSON error response.
 */
import { ERROR_CATALOG, type ErrorCode, type FieldError } from '../responses/error-response.js';

export class AppError extends Error {
  /** HTTP status code, taken from the catalogue. */
  public readonly status: number;

  constructor(
    public readonly code: ErrorCode,
    message?: string,
    /** Optional per-field problems, shown under the main message. */
    public readonly details?: FieldError[],
  ) {
    super(message ?? ERROR_CATALOG[code].message);
    this.name = 'AppError';
    this.status = ERROR_CATALOG[code].status;
  }
}
