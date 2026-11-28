/**
 * AUTH MIDDLEWARE — who is calling, and are they allowed to?
 *
 *   requireAuth          the caller must have a signed-in, active account. Sets `req.user`.
 *   requireRoles(...)    the signed-in caller must hold one of these roles. Use after requireAuth.
 *   requireCsrf          every state-changing call (POST/PATCH/PUT/DELETE) must echo the CSRF token
 *                        the browser received from GET /api/auth/csrf, in the X-CSRF-Token header.
 */
import type { RequestHandler } from 'express';
import { timingSafeEqual } from 'node:crypto';
import type { Role } from '../../generated/prisma/client.js';
import { AppError } from '../errors/app-error.js';
import { authRepository } from '../../modules/auth/auth.repository.js';

/** The signed-in person, as every controller sees them on `req.user`. */
export type UserSession = { id: number; name: string; email: string; role: Role; departmentId: number | null };
declare module 'express-serve-static-core' { interface Request { user?: UserSession } }

export const requireAuth: RequestHandler = async (req, _res, next) => {
  if (!req.session.userId) return next(new AppError('UNAUTHENTICATED'));
  // The account is re-read on every call, so disabling someone takes effect immediately rather
  // than when their session happens to expire.
  const user = await authRepository.findSessionUser(req.session.userId);
  if (!user?.active) return next(new AppError('UNAUTHENTICATED'));
  req.user = { id: user.id, name: user.name, email: user.email, role: user.role, departmentId: user.departmentId };
  // From here on, every log line for this request also says who made it.
  if (req.log) req.log = req.log.child({ userId: user.id, role: user.role });
  next();
};

export function requireRoles(...roles: Role[]): RequestHandler {
  return (req, _res, next) => req.user && roles.includes(req.user.role) ? next() : next(new AppError('FORBIDDEN'));
}

export const requireCsrf: RequestHandler = (req, _res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const expected = Buffer.from(req.session.csrfToken ?? '');
  const supplied = Buffer.from(req.get('x-csrf-token') ?? '');
  // Compared in constant time so the token cannot be guessed one character at a time.
  if (!expected.length || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return next(new AppError('CSRF_INVALID'));
  }
  next();
};
