import { z } from 'zod';

// Shared validation proves the workspace package is consumable by both applications.
export const healthResponseSchema = z.object({ status: z.literal('ok'), service: z.string() });
export type HealthResponse = z.infer<typeof healthResponseSchema>;
