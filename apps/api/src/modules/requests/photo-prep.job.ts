/**
 * PHOTO-PREP JOB — the step that used to be Marketing's, run by the worker.
 *
 * HR's Approve puts a request in CARD_BUILDING. This job picks it up, sends the coordinator's
 * original photo to the photo-prep service, stores what comes back as the EDITED photo, and moves
 * the request into IT's print queue. Nobody is waiting at a screen while it happens.
 *
 * It lives in the API package rather than the worker's own source because it needs the API's
 * Prisma client, the photo repository and `transition()`; the worker imports it through
 * `@kode/api/photo-prep` the same way it imports the outbox dispatcher.
 *
 * The owner's rule, 26 November 2026: a photo HR approves is prepared automatically; a photo HR
 * rejects is never touched. That is why this runs on CARD_BUILDING and nowhere else — the only way
 * into CARD_BUILDING is HR's Approve (or HR asking for another try, or the sweep below).
 *
 * Marketing is out of the process entirely (same day). A request that was already sitting in
 * Marketing's queue when that changed was approved by HR before it, so it is moved into
 * CARD_BUILDING here, once, and goes through the same step as every other approved request.
 *
 * What happens when it goes wrong:
 *
 *   the photo service is down          the request stays in CARD_BUILDING and is tried again,
 *                                      waiting longer each time, until it has been tried six
 *                                      times; only then does it become BUILD_FAILED.
 *   the photo cannot be used           BUILD_FAILED straight away, with the service's own reason
 *                                      on the request. Trying again would fail the same way.
 *
 * BUILD_FAILED sits in HR's queue, so the person who approved it sees it come back with the reason
 * and can return the request for a better photo. No email is sent for it on purpose (see
 * `eventForTransition`).
 *
 * This assumes one worker. Two would both do the work and the second would lose the optimistic
 * lock, which is safe but wasteful; the compose file runs one.
 */
import { readFile } from 'node:fs/promises';
import { PhotoKind, RequestStatus, Role } from '../../generated/prisma/client.js';
import { prisma } from '../../db/prisma.js';
import { absoluteStoragePath } from '../../common/utils/storage.js';
import { createModuleLogger } from '../../config/logger.js';
import { describePreparedPhoto } from './photo.processor.js';
import { latestPhotoOfKind, storePhoto } from './photo.repository.js';
import { PhotoPrepRejected, PhotoPrepUnavailable, preparePhoto } from './photo-prep.client.js';
import { transition } from './requests.workflow.js';

const log = createModuleLogger('photo-prep.job');

/// How long to wait before each further try when the service could not be reached: five seconds,
/// then fifteen, a minute, five minutes, fifteen. After the sixth try the request is failed and
/// HR is left to decide. A service that is merely restarting is back long before the end of that.
const BACKOFF_MS = [5_000, 15_000, 60_000, 300_000, 900_000];
const MAX_TRIES = BACKOFF_MS.length + 1;

/// Tries so far, per request, held in memory. A worker restart forgets them, which means a
/// request gets a fresh set of tries — the right way round, because a restart is itself the most
/// likely fix for whatever was failing.
const attempts = new Map<number, { tries: number; nextAt: number }>();

export type PhotoPrepOutcome = 'prepared' | 'failed' | 'waiting' | 'skipped';

/// Forgets every recorded try, so the next round starts fresh.
///
/// Nothing in the running portal calls this: a request id is never reused, so an entry for a
/// finished request is simply never looked at again. The test suite empties its database between
/// tests, which does reuse ids, and would otherwise inherit one test's backoff in the next.
export function forgetPhotoAttempts(): void {
  attempts.clear();
}

/// Prepares the photos of up to `limit` approved requests. Returns one outcome per request it
/// looked at, so the caller can log how a round went. Never throws: a request that cannot be
/// handled is either failed or left for the next round.
export async function prepareApprovedPhotos(limit = 2): Promise<PhotoPrepOutcome[]> {
  await adoptMarketingQueue();
  const waiting = await prisma.cardRequest.findMany({
    where: { status: RequestStatus.CARD_BUILDING },
    orderBy: { updatedAt: 'asc' },
    select: { id: true, version: true },
    take: limit,
  });
  const outcomes: PhotoPrepOutcome[] = [];
  for (const request of waiting) outcomes.push(await prepareOne(request.id, request.version));
  return outcomes;
}

/// Moves every request still in the retired Marketing queue into the photo step. Each one has
/// already been approved by HR, so nothing is being approved here: it is only being put on the
/// automatic path. A request someone else moved in the meantime loses the optimistic lock and is
/// simply looked at again next round.
async function adoptMarketingQueue(): Promise<void> {
  const stranded = await prisma.cardRequest.findMany({
    where: { status: RequestStatus.PENDING_MARKETING },
    select: { id: true, version: true },
    take: 20,
  });
  for (const request of stranded) {
    try {
      await transition({
        id: request.id, version: request.version, actorId: null, actorRole: Role.SYSTEM, to: 'CARD_BUILDING',
        action: 'MARKETING_STEP_AUTOMATED', mustMove: true,
      });
      log.info({ cardRequestId: request.id }, 'A request from the old Marketing queue joined the automatic photo step.');
    } catch (error) {
      log.warn({ cardRequestId: request.id, err: error }, 'Could not move a request out of the old Marketing queue; will try again.');
    }
  }
}

async function prepareOne(id: number, version: number): Promise<PhotoPrepOutcome> {
  const attempt = attempts.get(id);
  if (attempt && Date.now() < attempt.nextAt) return 'waiting';

  const original = await latestPhotoOfKind(id, PhotoKind.ORIGINAL);
  if (!original) {
    // Submitting without a photo is already refused, so this means the file record went missing
    // rather than that someone skipped a step. It will never succeed on a retry.
    return fail(id, version, 'This request has no original photo to prepare. Return it to the coordinator for a new photo.');
  }

  let source: Buffer;
  try { source = await readFile(absoluteStoragePath(original.storageKey)); }
  catch (error) {
    log.error({ cardRequestId: id, storageKey: original.storageKey, err: error }, 'The original photo file is missing from storage.');
    return fail(id, version, 'The uploaded photo file could not be found on the portal. Return the request so the photo can be uploaded again.');
  }

  try {
    const { buffer, meta } = await preparePhoto(source);
    const prepared = await describePreparedPhoto(buffer);
    // The file and its row go in first, then the move. If the portal stops between the two, the
    // next round prepares the photo again and the newer row simply wins — nothing is overwritten,
    // because every version of a photo is kept (photo.repository.ts).
    const stored = await storePhoto({ requestId: id, kind: PhotoKind.EDITED, uploadedById: null, photo: prepared });
    // `transition` rehashes the request's inputs from the newest photo, so the card that is
    // printed is provably the prepared one and not the original.
    await transition({
      id, version, actorId: null, actorRole: Role.SYSTEM, to: 'READY_TO_PRINT',
      action: 'PHOTO_PREPARED', mustMove: true,
    });
    attempts.delete(id);
    log.info({ cardRequestId: id, photoId: stored.id, width: prepared.width, height: prepared.height, ...meta }, 'Card photo prepared and sent to IT.');
    return 'prepared';
  } catch (error) {
    if (error instanceof PhotoPrepRejected) {
      log.warn({ cardRequestId: id, reason: error.message }, 'The photo could not be used for a card.');
      return fail(id, version, error.message);
    }
    if (error instanceof PhotoPrepUnavailable) return retryLater(id, version, error);
    // Anything else is a fault in our own code or in the database, and the next round will hit it
    // again. It is counted as a try so a request cannot spin forever.
    return retryLater(id, version, error);
  }
}

/// Counts a try and decides whether to wait or give up.
function retryLater(id: number, version: number, error: unknown): Promise<PhotoPrepOutcome> | PhotoPrepOutcome {
  const tries = (attempts.get(id)?.tries ?? 0) + 1;
  if (tries >= MAX_TRIES) {
    attempts.delete(id);
    log.error({ cardRequestId: id, tries, err: error }, 'Giving up on preparing this photo.');
    return fail(id, version, 'The photo could not be prepared automatically. Tell the Admin, then send this request back for a new photo.');
  }
  const wait = BACKOFF_MS[tries - 1] ?? BACKOFF_MS[BACKOFF_MS.length - 1] ?? 60_000;
  attempts.set(id, { tries, nextAt: Date.now() + wait });
  log.warn({ cardRequestId: id, tries, retryInMs: wait, err: error }, 'Could not prepare this photo; will try again.');
  return 'waiting';
}

/// Moves the request to BUILD_FAILED with a reason HR can read. If that move itself fails — most
/// likely because someone moved the request while we worked — the request is simply left where it
/// is and picked up again if it is still waiting.
async function fail(id: number, version: number, reason: string): Promise<PhotoPrepOutcome> {
  attempts.delete(id);
  try {
    await transition({
      id, version, actorId: null, actorRole: Role.SYSTEM, to: 'BUILD_FAILED',
      action: 'PHOTO_PREP_FAILED', mustMove: true, reason,
    });
    return 'failed';
  } catch (error) {
    log.error({ cardRequestId: id, err: error }, 'Could not record the failed photo step.');
    return 'skipped';
  }
}
