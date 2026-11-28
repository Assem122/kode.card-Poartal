/**
 * SUPPORT ROUTES — mounted at /api/support.
 *
 *   GET /contact   the address to write to when something goes wrong   (any signed-in person)
 *
 * There is no repository or validation file here because the module reads nothing of its own and
 * takes no input: it answers from the portal settings the Admin already maintains.
 */
import { Router } from 'express';
import { requireAuth } from '../../common/middleware/auth.middleware.js';
import { supportController } from './support.controller.js';

export const supportRouter = Router();

supportRouter.use(requireAuth);
supportRouter.get('/contact', supportController.contact);
