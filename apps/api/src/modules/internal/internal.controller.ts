/**
 * INTERNAL CONTROLLER. These answers are read by n8n, whose workflows expect exactly the
 * top-level shape below, so they go out as plain JSON rather than through sendOk.
 */
import type { Request, Response } from 'express';
import { internalService } from './internal.service.js';
import { staleRequestsQuerySchema } from './internal.validation.js';

export const internalController = {
  async staleRequests(req: Request, res: Response) {
    const { olderThanHours } = staleRequestsQuerySchema.parse(req.query);
    res.json(await internalService.staleRequests(olderThanHours));
  },
  async deliverySettings(_req: Request, res: Response) {
    res.json(await internalService.deliverySettings());
  },
};
