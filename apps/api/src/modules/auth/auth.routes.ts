/**
 * AUTH ROUTES — mounted at /api/auth.
 *
 *   GET  /csrf     start a session and get the CSRF token          (public)
 *   POST /login    sign in                       (public, limited per address and per account)
 *   GET  /me       the signed-in account                            (signed in)
 *   POST /logout   sign out                                         (signed in)
 *   GET  /roles    the roles an account can have                    (public)
 */
import { Router } from 'express';
import { requireAuth } from '../../common/middleware/auth.middleware.js';
import { loginAccountLimit, loginIpLimit } from '../../common/middleware/rate-limit.middleware.js';
import { authController } from './auth.controller.js';

export const authRouter = Router();

authRouter.get('/csrf', authController.csrf);
// Both limits must pass: the high per-address cap first, then the tight per-account one.
authRouter.post('/login', loginIpLimit, loginAccountLimit, authController.login);
authRouter.get('/me', requireAuth, authController.me);
authRouter.post('/logout', requireAuth, authController.logout);
authRouter.get('/roles', authController.roles);
