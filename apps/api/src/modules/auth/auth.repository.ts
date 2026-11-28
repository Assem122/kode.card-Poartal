/**
 * AUTH REPOSITORY — every database read and write the auth module makes, and nothing else.
 *
 * Layering used by every module in this API:
 *   routes      → which URL calls which controller, and which middleware guards it
 *   controller  → reads the HTTP request, calls the service, sends the response
 *   validation  → Zod schemas for what the client may send
 *   service     → the business rules (no Express objects in here)
 *   repository  → the Prisma queries (no business rules in here)
 */
import { prisma } from '../../db/prisma.js';
import { env } from '../../config/env.js';

/** How long an account stays locked after too many wrong passwords (ACCOUNT_LOCK_MINUTES). */
const LOCK_MS = env.ACCOUNT_LOCK_MINUTES * 60_000;

export const authRepository = {
  /** The account a sign-in names, with the fields needed to check the password and lock state. */
  findByEmail(email: string) {
    return prisma.user.findUnique({ where: { email: email.toLowerCase() } });
  },

  /** The few fields `requireAuth` needs on every call. */
  findSessionUser(id: number) {
    return prisma.user.findUnique({
      where: { id },
      select: { id: true, name: true, email: true, role: true, departmentId: true, active: true },
    });
  },

  /** Counts a wrong password and locks the account for ACCOUNT_LOCK_MINUTES once it reaches `lockAfter`. */
  recordFailedLogin(id: number, failedLoginCount: number, lockAfter: number) {
    return prisma.user.update({
      where: { id },
      data: { failedLoginCount, lockedUntil: failedLoginCount >= lockAfter ? new Date(Date.now() + LOCK_MS) : null },
    });
  },

  /** A good password clears the failure counter and any lock. */
  clearFailedLogins(id: number) {
    return prisma.user.update({ where: { id }, data: { failedLoginCount: 0, lockedUntil: null } });
  },
};
