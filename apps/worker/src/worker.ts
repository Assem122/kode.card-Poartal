/**
 * THE WORKER — the portal's background hands. Two jobs, both polled, neither waited on by anybody.
 *
 *   the outbox      every email the portal owes is a row in the database; this sends them on to
 *                   n8n. Polled every second, because a person is usually waiting for the email.
 *   photo prep      a request HR has just approved has its photo cut out, lit and placed on the
 *                   club's grey, and then goes into IT's print queue. Polled every three seconds:
 *                   one photo takes a second or two of processor time, so asking more often would
 *                   only pile work up behind itself.
 *
 * Each job guards itself with a `busy` flag, so a slow round is never overlapped by the next one,
 * and the two jobs are independent: a photo service that is down does not hold up the email queue.
 */
import pino from 'pino';
import { dispatchBatch } from '@kode/api/outbox';
import { prepareApprovedPhotos } from '@kode/api/photo-prep';

const logger = pino({ level: process.env.LOG_LEVEL ?? 'info' });

/// Runs `job` on a timer, never twice at once, and never letting a failure stop the timer.
function every(ms: number, name: string, job: () => Promise<unknown>) {
  let busy = false;
  return setInterval(async () => {
    if (busy) return;
    busy = true;
    try { await job(); }
    catch (error) { logger.error({ err: error, job: name }, 'Worker job failed'); }
    finally { busy = false; }
  }, ms);
}

const timers = [
  every(1_000, 'outbox', () => dispatchBatch(10)),
  // Two photos per round. Each one holds the photo service for a second or two, and it handles one
  // at a time, so a bigger batch would just queue inside it.
  every(3_000, 'photo-prep', async () => {
    const outcomes = await prepareApprovedPhotos(2);
    const done = outcomes.filter((outcome) => outcome === 'prepared' || outcome === 'failed');
    if (done.length) logger.info({ outcomes }, 'Card photos prepared');
  }),
];

logger.info('Worker started: outbox and photo prep.');
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => { for (const timer of timers) clearInterval(timer); process.exit(0); });
}
