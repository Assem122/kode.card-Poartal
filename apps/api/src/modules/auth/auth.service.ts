/**
 * AUTH SERVICE — the sign-in rules.
 *
 *  - An unknown email, a disabled account, a locked account and a wrong password all give the SAME
 *    answer ("Email or password is incorrect."), so the form cannot be used to discover which
 *    emails exist.
 *  - Five wrong passwords in a row lock the account for ACCOUNT_LOCK_MINUTES (5 by default).
 *    That lock lives in the database, so it survives a restart, and it is separate from the
 *    per-account sign-in limiter in rate-limit.middleware.ts.
 */
import argon2 from 'argon2';
import { Role } from '../../generated/prisma/client.js';
import { AppError } from '../../common/errors/app-error.js';
import { createModuleLogger } from '../../config/logger.js';
import { authRepository } from './auth.repository.js';
import type { LoginInput } from './auth.validation.js';

const log = createModuleLogger('auth');
const LOCK_AFTER_FAILURES = 5;

export const authService = {
  /** Checks the credentials and returns the public part of the account. Throws LOGIN_FAILED otherwise. */
  async verifyCredentials(input: LoginInput) {
    const user = await authRepository.findByEmail(input.email);
    const locked = user?.lockedUntil && user.lockedUntil > new Date();
    if (!user || !user.active || locked) {
      // Log the real reason for the Admin, but never tell the caller which one it was.
      log.warn({ email: input.email.toLowerCase(), reason: !user ? 'unknown-email' : !user.active ? 'disabled' : 'locked' }, 'Sign-in refused');
      throw new AppError('LOGIN_FAILED');
    }

    const valid = await argon2.verify(user.passwordHash, input.password);
    if (!valid) {
      const failures = user.failedLoginCount + 1;
      await authRepository.recordFailedLogin(user.id, failures, LOCK_AFTER_FAILURES);
      log.warn({ userId: user.id, failures, locked: failures >= LOCK_AFTER_FAILURES }, 'Sign-in failed: wrong password');
      throw new AppError('LOGIN_FAILED');
    }

    await authRepository.clearFailedLogins(user.id);
    log.info({ userId: user.id, role: user.role }, 'Signed in');
    return { id: user.id, name: user.name, email: user.email, role: user.role, departmentId: user.departmentId };
  },

  /** Roles a person can be given. SYSTEM is the worker's own identity and is never offered. */
  assignableRoles() {
    return Object.values(Role).filter((role) => role !== 'SYSTEM');
  },
};
