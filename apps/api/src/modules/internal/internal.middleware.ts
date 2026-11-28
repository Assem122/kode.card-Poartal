/**
 * INTERNAL ACCESS GUARD — the /internal routes are for n8n and the worker, never for browsers.
 *
 * A caller must BOTH come from an allowed network (INTERNAL_ALLOWED_CIDRS, by default the local
 * machine and the Docker networks) AND send the shared PORTAL_INTERNAL_KEY in X-Internal-Key.
 */
import type { RequestHandler } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { env } from '../../config/env.js';
import { AppError } from '../../common/errors/app-error.js';

const keyBuffer = Buffer.from(env.PORTAL_INTERNAL_KEY);

/** True when `address` is inside one of the configured CIDR ranges (IPv4, plus ::1). */
export function allowedAddress(address: string): boolean {
  const candidate = address.replace(/^::ffff:/, '');
  return env.INTERNAL_ALLOWED_CIDRS.split(',').map((part) => part.trim()).some((cidr) => {
    if (cidr === '::1/128') return candidate === '::1';
    const [network, bitsText] = cidr.split('/');
    if (!network || !bitsText || candidate.includes(':') || network.includes(':')) return candidate === cidr.replace('/128', '');
    const bits = Number(bitsText);
    const toInt = (ip: string) => ip.split('.').reduce((value, octet) => value * 256 + Number(octet), 0) >>> 0;
    if (bits < 0 || bits > 32 || !/^\d{1,3}(\.\d{1,3}){3}$/.test(candidate)) return false;
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    return (toInt(candidate) & mask) === (toInt(network) & mask);
  });
}

export const internalOnly: RequestHandler = (req, _res, next) => {
  const supplied = Buffer.from(req.get('X-Internal-Key') ?? '');
  // The key is compared in constant time so it cannot be guessed one character at a time.
  if (!allowedAddress(req.socket.remoteAddress ?? '') || supplied.length !== keyBuffer.length || !timingSafeEqual(supplied, keyBuffer)) {
    req.log?.warn({ ip: req.socket.remoteAddress }, 'Internal route refused');
    return next(new AppError('INTERNAL_UNAUTHORIZED'));
  }
  next();
};
