/**
 * PHOTO-PREP CLIENT — how the portal talks to the photo-prep service (services/photo-prep).
 *
 * That service is the step Marketing used to do by hand: it cuts the person out of whatever was
 * behind them and puts them on the club's grey at the card's size and brightness. It is reached on
 * the compose network only, at PHOTO_PREP_URL, and it holds no state: bytes in, bytes out.
 *
 * Two calls, matching its two endpoints:
 *
 *   checkPhoto(bytes)    is this photo usable? Changes nothing. Called while the coordinator is
 *                        still on the upload screen, so a photo that cannot work is refused while
 *                        they can still take another one.
 *   preparePhoto(bytes)  do the work. Called after HR has approved, so a photo HR rejected is
 *                        never processed.
 *
 * Both throw `PhotoPrepUnavailable` when the service could not be reached or did not answer in
 * time, and `PhotoPrepRejected` when the service answered but refused the photo. The difference
 * matters: the first is our problem and worth retrying, the second is the photo's and never will
 * be.
 */
import { env } from '../../config/env.js';
import { createModuleLogger } from '../../config/logger.js';

const log = createModuleLogger('photo-prep');

/// The service is down, unreachable or too slow. Retrying later may well work.
export class PhotoPrepUnavailable extends Error {
  constructor(message: string, readonly cause?: unknown) {
    super(message);
    this.name = 'PhotoPrepUnavailable';
  }
}

/// The service answered and refused this photo. The reason is written to be read by a person.
export class PhotoPrepRejected extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PhotoPrepRejected';
  }
}

/// What `/check` reports back. `problems` is why a card cannot be printed from this photo, each
/// line already worded for the coordinator. `warnings` are things HR should look at but which do
/// not stop the card. `metrics` is measurements, for the log and for support questions.
export type PhotoCheck = {
  ok: boolean;
  problems: string[];
  warnings: string[];
  metrics: Record<string, number>;
};

/// The measurements `/prepare` returns alongside the finished JPEG, in the X-Photo-Meta header.
export type PhotoPrepMeta = {
  headWidth?: number; gamma?: number; scale?: number; enlarged?: boolean;
  width?: number; height?: number;
};

export type PreparedPhoto = { buffer: Buffer; meta: PhotoPrepMeta };

function endpoint(path: string): string {
  return `${env.PHOTO_PREP_URL.replace(/\/$/, '')}${path}`;
}

/// One POST of raw image bytes, with a timeout, turning every way it can go wrong into one of the
/// two errors above.
async function post(path: string, image: Buffer): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(endpoint(path), {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(image.length) },
      // A Buffer is a Uint8Array, but its own .buffer may be a slice of a larger pool, so the
      // bytes are copied into one of exactly the right length before they are sent.
      body: new Uint8Array(image),
      signal: AbortSignal.timeout(env.PHOTO_PREP_TIMEOUT_MS),
    });
  } catch (error) {
    throw new PhotoPrepUnavailable('The photo service could not be reached.', error);
  }
  if (response.ok) return response;

  // 422 is the service's own "this photo cannot be used", and carries a sentence for the person.
  // Anything else (500, 502, a proxy page) is a fault on our side of the line.
  const body = await response.text().catch(() => '');
  const reason = readError(body);
  if (response.status === 422 || response.status === 413) {
    throw new PhotoPrepRejected(reason ?? 'That photo could not be used for a card.');
  }
  throw new PhotoPrepUnavailable(`The photo service answered ${response.status}${reason ? `: ${reason}` : ''}.`);
}

/// The service's errors are `{"error": "..."}`. Anything else is not quoted back to a person,
/// because an HTML error page or a stack trace is not a sentence they can act on.
function readError(body: string): string | null {
  try {
    const parsed: unknown = JSON.parse(body);
    if (parsed && typeof parsed === 'object' && typeof (parsed as { error?: unknown }).error === 'string') {
      return (parsed as { error: string }).error;
    }
  } catch { /* not JSON */ }
  return null;
}

/// Looks at a photo without changing it. Throws `PhotoPrepUnavailable` if the service is not
/// there, which the caller decides what to do about: at upload time we store the photo anyway.
export async function checkPhoto(image: Buffer): Promise<PhotoCheck> {
  const response = await post('/check', image);
  let parsed: unknown;
  try { parsed = await response.json(); }
  catch (error) { throw new PhotoPrepUnavailable('The photo service gave an answer we could not read.', error); }
  const result = parsed as Partial<PhotoCheck> | null;
  if (!result || typeof result.ok !== 'boolean') {
    throw new PhotoPrepUnavailable('The photo service gave an answer we could not read.');
  }
  const check: PhotoCheck = {
    ok: result.ok,
    problems: Array.isArray(result.problems) ? result.problems.filter((line): line is string => typeof line === 'string') : [],
    warnings: Array.isArray(result.warnings) ? result.warnings.filter((line): line is string => typeof line === 'string') : [],
    metrics: result.metrics && typeof result.metrics === 'object' ? result.metrics as Record<string, number> : {},
  };
  log.debug({ ok: check.ok, problems: check.problems.length, warnings: check.warnings.length, metrics: check.metrics }, 'Photo checked');
  return check;
}

/// Prepares the card photo. The JPEG comes back as the body; the measurements come back in the
/// X-Photo-Meta header, which is logged so a card that looks wrong can be explained afterwards.
export async function preparePhoto(image: Buffer): Promise<PreparedPhoto> {
  const response = await post('/prepare', image);
  const type = response.headers.get('content-type') ?? '';
  if (!type.startsWith('image/')) {
    throw new PhotoPrepUnavailable(`The photo service returned ${type || 'no content type'} instead of an image.`);
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  if (!buffer.length) throw new PhotoPrepUnavailable('The photo service returned an empty image.');
  let meta: PhotoPrepMeta = {};
  const header = response.headers.get('x-photo-meta');
  if (header) {
    try { meta = JSON.parse(header) as PhotoPrepMeta; }
    // The picture is what matters; losing the measurements is not a reason to fail the card.
    catch { log.warn({ header }, 'Could not read the photo service measurements.'); }
  }
  return { buffer, meta };
}
