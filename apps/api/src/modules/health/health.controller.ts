/**
 * HEALTH CONTROLLER — for Docker, Caddy and monitoring, not for people.
 *   /health, /healthz  the process is up and answering
 *   /readyz            the process AND the database answer (used before sending traffic)
 */
import type { Request, Response } from 'express';
import { prisma } from '../../db/prisma.js';

export const healthController = {
  health(_req: Request, res: Response) {
    res.status(200).json({ status: 'ok', service: 'kode-card-portal-api' });
  },
  liveness(_req: Request, res: Response) {
    res.status(200).json({ status: 'ok' });
  },
  async readiness(req: Request, res: Response) {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.status(200).json({ status: 'ready' });
    } catch (error) {
      req.log?.error({ err: error }, 'Readiness check failed: database unreachable');
      res.status(503).json({ status: 'not-ready' });
    }
  },
};
