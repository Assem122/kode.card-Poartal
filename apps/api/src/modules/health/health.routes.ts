/** HEALTH ROUTES — mounted at the root: /health, /healthz, /readyz. */
import { Router } from 'express';
import { healthController as c } from './health.controller.js';

export const healthRouter = Router();
healthRouter.get('/health', c.health);
healthRouter.get('/healthz', c.liveness);
healthRouter.get('/readyz', c.readiness);
