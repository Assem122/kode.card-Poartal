import { createHmac } from 'node:crypto';
import type { Prisma } from '../../generated/prisma/client.js';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { prisma } from '../../db/prisma.js';

type NotificationRow = { id: number; requestId: number; event: string; idempotencyKey: string; payload: Prisma.JsonValue; attempts: number };

/// Retry schedule from architecture 9.1: 1 min, 5 min, 15 min, 1 h, then 6 h until the eighth
/// attempt, so a short n8n or SMTP outage never loses an email or a card build.
const BACKOFF_MS = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000, 6 * 60 * 60_000];
const MAX_ATTEMPTS = 8;
/// A claimed row is leased for this long. If the worker is killed mid-send, the lease expires and
/// another worker picks the row up instead of it being stuck in PROCESSING forever.
const LEASE_MS = 5 * 60_000;

export async function dispatchOne() {
  const row = await prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<NotificationRow[]>`
      SELECT "id", "requestId", "event", "idempotencyKey", "payload", "attempts"
      FROM "Notification"
      WHERE "status" IN ('PENDING', 'PROCESSING') AND "availableAt" <= NOW()
      ORDER BY "createdAt"
      FOR UPDATE SKIP LOCKED
      LIMIT 1`;
    const candidate = rows[0];
    if (!candidate) return null;
    await tx.notification.update({ where: { id: candidate.id }, data: { status: 'PROCESSING', attempts: { increment: 1 }, availableAt: new Date(Date.now() + LEASE_MS) } });
    return candidate;
  });
  if (!row) return false;

  const body = JSON.stringify(row.payload);
  const payloadObject = row.payload && typeof row.payload === 'object' && !Array.isArray(row.payload) ? row.payload as Prisma.JsonObject : {};
  const deliveryValue = payloadObject['delivery'];
  const delivery = deliveryValue && typeof deliveryValue === 'object' && !Array.isArray(deliveryValue) ? deliveryValue as Prisma.JsonObject : undefined;
  const endpointsValue = delivery?.['workflowEndpoints'];
  const endpoints = endpointsValue && typeof endpointsValue === 'object' && !Array.isArray(endpointsValue) ? endpointsValue as Prisma.JsonObject : undefined;
  if (delivery?.['notificationsEnabled'] === false) {
    await prisma.notification.update({ where: { id: row.id }, data: { status: 'SENT', sentAt: new Date(), lastError: 'Suppressed by Admin notification setting.' } });
    return true;
  }
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const signature = createHmac('sha256', env.PORTAL_WEBHOOK_SECRET).update(`${timestamp}.${body}`).digest('hex');
  // Every row is an email event now: the card builder workflow was retired when the PDF moved
  // into the portal itself (addendum v2, section 7).
  const endpoint = new URL(String(endpoints?.['eventRouter'] ?? '/webhook/portal-events'), env.N8N_BASE_URL);
  const timeoutMs = 15_000;
  try {
    const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Portal-Timestamp': timestamp, 'X-Portal-Signature': `sha256=${signature}`, 'X-Idempotency-Key': row.idempotencyKey }, body, signal: AbortSignal.timeout(timeoutMs) });
    const result = await response.json().catch(() => ({})) as { status?: string };
    if (!response.ok || !['sent', 'duplicate'].includes(result.status ?? '')) throw new Error(`Workflow returned ${response.status} ${result.status ?? 'unknown'}`);
    await prisma.notification.update({ where: { id: row.id }, data: { status: 'SENT', sentAt: new Date(), lastError: null } });
  } catch (error) {
    const attempts = row.attempts + 1;
    const exhausted = attempts >= MAX_ATTEMPTS;
    const message = error instanceof Error ? error.message.slice(0, 900) : 'Unknown workflow delivery error';
    const wait = BACKOFF_MS[Math.min(attempts - 1, BACKOFF_MS.length - 1)]!;
    await prisma.notification.update({ where: { id: row.id }, data: { status: exhausted ? 'FAILED' : 'PENDING', lastError: message, availableAt: new Date(Date.now() + wait) } });
    logger.warn({ notificationId: row.id, attempts, exhausted, err: message }, 'Outbox delivery failed');
  }
  return true;
}

export async function dispatchBatch(batchSize = 10) {
  for (let i = 0; i < batchSize; i += 1) if (!await dispatchOne()) break;
}
