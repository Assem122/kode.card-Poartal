/**
 * SUPPORT CONTROLLER — turns the HTTP call into a service call and the result into a response.
 */
import type { Request, Response } from 'express';
import { sendOk } from '../../common/responses/success-response.js';
import { supportService } from './support.service.js';

export const supportController = {
  /** GET /api/support/contact — the address the Contact support button writes to. */
  async contact(_req: Request, res: Response) {
    sendOk(res, await supportService.contact());
  },
};
