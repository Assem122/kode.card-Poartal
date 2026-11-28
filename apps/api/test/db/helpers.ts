import argon2 from 'argon2';
import sharp from 'sharp';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { app } from '../../src/app.js';
import { prisma } from '../../src/db/prisma.js';
import { Role } from '../../src/generated/prisma/client.js';

/// A tiny HTTP client that keeps the session cookie and CSRF token, so a test can act as a role
/// through the real middleware stack instead of calling services directly.
export class PortalClient {
  private cookie = '';
  private csrfToken = '';
  constructor(private readonly baseUrl: string) {}

  async request(path: string, init: RequestInit & { json?: unknown } = {}): Promise<{ status: number; body: any }> {
    const headers = new Headers(init.headers);
    if (this.cookie) headers.set('cookie', this.cookie);
    if (this.csrfToken) headers.set('x-csrf-token', this.csrfToken);
    let body = init.body;
    if (init.json !== undefined) {
      headers.set('content-type', 'application/json');
      body = JSON.stringify(init.json);
    }
    const response = await fetch(`${this.baseUrl}${path}`, { ...init, headers, body });
    const setCookie = response.headers.get('set-cookie');
    if (setCookie) this.cookie = setCookie.split(';')[0]!;
    const text = await response.text();
    let parsed: unknown = text;
    try { parsed = text ? JSON.parse(text) : null; } catch { /* a stream such as a photo or PDF */ }
    return { status: response.status, body: parsed as any };
  }

  /// Starts a session and takes the CSRF token, which every state-changing call must send.
  async prepareCsrf(): Promise<void> {
    const csrf = await this.request('/api/auth/csrf');
    this.csrfToken = csrf.body.csrfToken;
  }

  async login(email: string, password: string): Promise<void> {
    await this.prepareCsrf();
    const result = await this.request('/api/auth/login', { method: 'POST', json: { email, password } });
    if (result.status !== 200) throw new Error(`Login failed for ${email}: ${result.status} ${JSON.stringify(result.body)}`);
    this.csrfToken = result.body.csrfToken;
  }

  async upload(path: string, file: { name: string; type: string; bytes: Buffer }, fields: Record<string, string> = {}): Promise<{ status: number; body: any }> {
    const form = new FormData();
    form.append(path.endsWith('/card-file') ? 'file' : 'photo', new Blob([new Uint8Array(file.bytes)], { type: file.type }), file.name);
    for (const [key, value] of Object.entries(fields)) form.append(key, value);
    return this.request(path, { method: 'POST', body: form });
  }
}

export async function startTestServer(): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const address = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())),
  };
}

export async function resetDatabase(): Promise<void> {
  // The photo step waits longer after each failure, remembered per request id in the worker. The
  // database restarts its ids from 1 below, so without this a request in one test would inherit
  // the backoff of a different request with the same id in the test before it.
  const { forgetPhotoAttempts } = await import('../../src/modules/requests/photo-prep.job.js');
  forgetPhotoAttempts();
  // user_sessions is created by the session store on first use, so only truncate what exists.
  const wanted = ['PhotoAsset', 'Notification', 'RequestEvent', 'CardRequest', 'AuditLog', 'PortalSetting', 'User', 'Department', 'user_sessions'];
  const present = await prisma.$queryRaw<{ tablename: string }[]>`SELECT "tablename" FROM pg_tables WHERE "schemaname" = current_schema()`;
  const names = present.map((row) => row.tablename).filter((name) => wanted.includes(name));
  if (names.length) await prisma.$executeRawUnsafe(`TRUNCATE ${names.map((name) => `"${name}"`).join(', ')} RESTART IDENTITY CASCADE`);
}

export const TEST_PASSWORD = 'TestPassword!2026';

export async function seedPeople() {
  const [clubOps, marketingDept] = await Promise.all([
    prisma.department.create({ data: { name: 'Club Operations' } }),
    prisma.department.create({ data: { name: 'Marketing' } }),
  ]);
  const passwordHash = await argon2.hash(TEST_PASSWORD, { type: argon2.argon2id });
  const make = (name: string, role: Role, departmentId: number | null) =>
    prisma.user.create({ data: { email: `${name}@example.com`, name: name.toUpperCase(), passwordHash, role, departmentId } });
  const [coordinator, otherCoordinator, hr, marketing, it, admin] = await Promise.all([
    make('coordinator', Role.COORDINATOR, clubOps.id),
    make('coordinator2', Role.COORDINATOR, marketingDept.id),
    make('hr', Role.HR, null),
    make('marketing', Role.MARKETING, marketingDept.id),
    make('it', Role.IT, null),
    make('admin', Role.ADMIN, null),
  ]);
  // Job titles belong to a department, and a request may only use its department's titles.
  const [coachTitle, supervisorTitle, lifeguardTitle, designerTitle] = await Promise.all([
    prisma.jobTitle.create({ data: { name: 'Coach', departmentId: clubOps.id } }),
    prisma.jobTitle.create({ data: { name: 'Front Desk Supervisor', departmentId: clubOps.id } }),
    prisma.jobTitle.create({ data: { name: 'Lifeguard', departmentId: clubOps.id } }),
    prisma.jobTitle.create({ data: { name: 'Designer', departmentId: marketingDept.id } }),
  ]);
  return { clubOps, marketingDept, coordinator, otherCoordinator, hr, marketing, it, admin, coachTitle, supervisorTitle, lifeguardTitle, designerTitle };
}

/// A stand-in for the photo-prep service, on the port run-db-tests.mjs points the API at.
///
/// The real service is Python and needs a 400 MB model; a test only needs something that answers
/// the way it answers. `answer` lets one test make it refuse a photo, or fall over, and see what
/// the portal does about it.
export type PhotoPrepStub = {
  close: () => Promise<void>;
  /// How many photos it has been asked to prepare.
  prepared: () => number;
  /// Refuse the next photo with this reason (422), the way the real service refuses one that has
  /// nobody in it. `null` goes back to preparing photos normally.
  refuse: (reason: string | null) => void;
  /// Answer every call with a 500, the way a service that is restarting would.
  breakIt: (broken: boolean) => void;
};

export async function startStubPhotoPrep(): Promise<PhotoPrepStub> {
  // A real one-pixel grey JPEG, so the portal's own `describePreparedPhoto` can read its size.
  const jpeg = await sharp({ create: { width: 960, height: 1280, channels: 3, background: '#b5b5b5' } }).jpeg().toBuffer();
  let count = 0;
  let refusal: string | null = null;
  let broken = false;

  const server = createServer((request, response) => {
    request.resume();
    request.on('end', () => {
      if (broken) { response.writeHead(500, { 'Content-Type': 'text/plain' }); return response.end('restarting'); }
      if (refusal) { response.writeHead(422, { 'Content-Type': 'application/json' }); return response.end(JSON.stringify({ error: refusal })); }
      if (request.url === '/check') {
        response.writeHead(200, { 'Content-Type': 'application/json' });
        return response.end(JSON.stringify({ ok: true, problems: [], warnings: [], metrics: { faceWidth: 420 } }));
      }
      count += 1;
      response.writeHead(200, { 'Content-Type': 'image/jpeg', 'X-Photo-Meta': JSON.stringify({ headWidth: 456, gamma: 0.84, scale: 1.02, width: 960, height: 1280 }) });
      response.end(jpeg);
    });
  });
  await new Promise<void>((resolve) => server.listen(18081, '127.0.0.1', resolve));
  return {
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
    prepared: () => count,
    refuse: (reason) => { refusal = reason; },
    breakIt: (value) => { broken = value; },
  };
}

/// Runs the photo step the worker would run, once, and returns what happened to each request it
/// looked at. A test calls this instead of waiting for a background timer.
export async function runPhotoStep(limit = 5) {
  const { prepareApprovedPhotos } = await import('../../src/modules/requests/photo-prep.job.js');
  return prepareApprovedPhotos(limit);
}
