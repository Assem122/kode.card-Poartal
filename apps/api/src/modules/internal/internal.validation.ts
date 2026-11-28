/** INTERNAL VALIDATION — the query strings n8n may send. */
import { z } from 'zod';

/** GET /internal/stale-requests?olderThanHours=48 — defaults to the Admin's reminder setting. */
export const staleRequestsQuerySchema = z.object({ olderThanHours: z.coerce.number().int().min(1).max(720).optional() });
