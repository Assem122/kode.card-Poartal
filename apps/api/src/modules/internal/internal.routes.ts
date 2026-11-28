/**
 * INTERNAL ROUTES — mounted at /internal (not under /api, so nginx never exposes them).
 *
 *   GET /stale-requests      requests waiting too long, for the daily reminder email
 *   GET /delivery-settings   stage email addresses, for the failure-alert workflow
 */
import { Router } from 'express';
import { internalOnly } from './internal.middleware.js';
import { internalController as c } from './internal.controller.js';

export const internalRouter = Router();
internalRouter.use(internalOnly);

internalRouter.get('/stale-requests', c.staleRequests);
internalRouter.get('/delivery-settings', c.deliverySettings);
