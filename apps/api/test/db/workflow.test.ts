import assert from 'node:assert/strict';
import test, { after, before, beforeEach } from 'node:test';
import sharp from 'sharp';
import { prisma } from '../../src/db/prisma.js';
import { PhotoKind, RequestStatus } from '../../src/generated/prisma/client.js';
import { PortalClient, TEST_PASSWORD, resetDatabase, runPhotoStep, seedPeople, startStubPhotoPrep, startTestServer, type PhotoPrepStub } from './helpers.js';

let server: Awaited<ReturnType<typeof startTestServer>>;
let people: Awaited<ReturnType<typeof seedPeople>>;
/// Stands in for services/photo-prep, which is Python and needs a 400 MB model.
let photos: PhotoPrepStub;

const printPhoto = (width = 1112, height = 1182) => sharp({ create: { width, height, channels: 3, background: '#4a5c6a' } }).jpeg().toBuffer();

before(async () => { server = await startTestServer(); photos = await startStubPhotoPrep(); });
after(async () => { await photos.close(); await server.close(); await prisma.$disconnect(); });
beforeEach(async () => { await resetDatabase(); people = await seedPeople(); });

async function signIn(who: 'coordinator' | 'coordinator2' | 'hr' | 'marketing' | 'it' | 'admin') {
  const client = new PortalClient(server.baseUrl);
  await client.login(`${who}@example.com`, TEST_PASSWORD);
  return client;
}

async function openRequest(employeeId = '1001') {
  const coordinator = await signIn('coordinator');
  const created = await coordinator.request('/api/requests', { method: 'POST', json: { employeeId, firstName: 'Sara', lastName: 'Ahmed', jobTitleId: people.supervisorTitle.id, departmentId: people.clubOps.id, staffLevel: 'SUPERVISOR_SENIOR' } });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const id = created.body.item.id as number;
  const photo = await coordinator.upload(`/api/requests/${id}/photo`, { name: 'staff.jpg', type: 'image/jpeg', bytes: await printPhoto() });
  assert.equal(photo.status, 200, JSON.stringify(photo.body));
  const submitted = await coordinator.request(`/api/requests/${id}/submit`, { method: 'POST', json: { version: created.body.item.version } });
  assert.equal(submitted.status, 200, JSON.stringify(submitted.body));
  return { coordinator, id, version: submitted.body.item.version as number };
}

test('one card walks from submitted to printed, and every step is audited', async () => {
  const { id, version } = await openRequest();

  const hr = await signIn('hr');
  const approved = await hr.request(`/api/requests/${id}/hr/approve`, { method: 'POST', json: { version } });
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  // Approve hands the request to the portal, not to a person: there is no Marketing stage left
  // (owner's instruction, 26 November 2026).
  assert.equal(approved.body.item.status, RequestStatus.CARD_BUILDING);

  // What the worker does a moment later: prepare the photo and put the card in IT's queue.
  assert.deepEqual(await runPhotoStep(), ['prepared']);
  assert.equal(photos.prepared(), 1, 'the photo service was asked for exactly one card photo');
  const afterPrep = await prisma.cardRequest.findUniqueOrThrow({ where: { id }, select: { status: true } });
  assert.equal(afterPrep.status, RequestStatus.READY_TO_PRINT);
  // The prepared photo is stored beside the original, and is the one the card is built from.
  const prepared = await prisma.photoAsset.findMany({ where: { requestId: id }, orderBy: { id: 'asc' }, select: { kind: true } });
  assert.deepEqual(prepared.map((photo) => photo.kind), [PhotoKind.ORIGINAL, PhotoKind.EDITED]);

  const it = await signIn('it');
  const queue = await it.request('/api/requests');
  const ready = queue.body.items.find((item: { id: number }) => item.id === id);
  const printed = await it.request(`/api/requests/${id}/print`, { method: 'POST', json: { version: ready.version } });
  assert.equal(printed.status, 200, JSON.stringify(printed.body));
  assert.equal(printed.body.item.status, RequestStatus.PRINTED);

  const events = await prisma.requestEvent.findMany({ where: { requestId: id }, orderBy: { id: 'asc' }, select: { action: true, fromStatus: true, toStatus: true } });
  assert.deepEqual(events.map((event) => event.action), [
    'PHOTO_UPLOADED_ORIGINAL', 'PENDING_HR', 'CARD_BUILDING', 'PHOTO_PREPARED', 'PRINTED',
  ]);
  const notifications = await prisma.notification.findMany({ where: { requestId: id }, orderBy: { id: 'asc' }, select: { event: true, idempotencyKey: true } });
  // The photo step itself sends no email: it lasts a second or two, and the card's arrival in
  // IT's queue is the thing worth telling anyone about.
  assert.deepEqual(notifications.map((row) => row.event), [
    'request.submitted', 'request.ready_to_print', 'request.printed',
  ]);
  assert.equal(new Set(notifications.map((row) => row.idempotencyKey)).size, notifications.length, 'every outbox row gets its own key');
});

test('both photo versions are kept, and the untouched original can still be fetched', async () => {
  const { id, version } = await openRequest();
  const hr = await signIn('hr');
  await hr.request(`/api/requests/${id}/hr/approve`, { method: 'POST', json: { version } });
  await runPhotoStep();

  const stored = await prisma.photoAsset.findMany({ where: { requestId: id }, orderBy: { id: 'asc' } });
  assert.deepEqual(stored.map((photo) => photo.kind), [PhotoKind.ORIGINAL, PhotoKind.EDITED]);
  assert.ok(stored[0]!.width >= 1000, 'the original is kept at full resolution');
  assert.notEqual(stored[0]!.storageKey, stored[1]!.storageKey, 'the prepared photo never overwrites the original');
  // Which matters because a photo HR later decides against must still be there to look at.
  const original = await hr.request(`/api/requests/${id}/photo?kind=original&download=1`);
  assert.equal(original.status, 200);
});

test('a photo the service refuses waits with HR, with the reason, and can be tried again', async () => {
  const { id, version } = await openRequest();
  const hr = await signIn('hr');
  const approved = await hr.request(`/api/requests/${id}/hr/approve`, { method: 'POST', json: { version } });
  assert.equal(approved.body.item.status, RequestStatus.CARD_BUILDING);

  photos.refuse('Nobody could be separated from the background in that photo.');
  assert.deepEqual(await runPhotoStep(), ['failed']);
  const failed = await prisma.cardRequest.findUniqueOrThrow({ where: { id }, select: { status: true, returnReason: true, version: true } });
  assert.equal(failed.status, RequestStatus.BUILD_FAILED);
  assert.match(failed.returnReason ?? '', /separated from the background/);
  // No card photo was stored, so nothing half-made can reach the printer.
  assert.equal(await prisma.photoAsset.count({ where: { requestId: id, kind: PhotoKind.EDITED } }), 0);

  // It is in HR's own queue, which is where HR is already looking.
  const queue = await hr.request('/api/requests');
  assert.ok(queue.body.items.some((item: { id: number }) => item.id === id), 'HR sees the failed request');

  // And once the reason is dealt with, HR asks for another go.
  photos.refuse(null);
  const retry = await hr.request(`/api/requests/${id}/hr/retry-photo`, { method: 'POST', json: { version: failed.version } });
  assert.equal(retry.status, 200, JSON.stringify(retry.body));
  assert.equal(retry.body.item.status, RequestStatus.CARD_BUILDING);
  assert.deepEqual(await runPhotoStep(), ['prepared']);
  const ready = await prisma.cardRequest.findUniqueOrThrow({ where: { id }, select: { status: true, returnReason: true } });
  assert.equal(ready.status, RequestStatus.READY_TO_PRINT);
  assert.equal(ready.returnReason, null, 'the old reason is cleared once the card moves on');
});

test('a photo service that is simply down is tried again, not failed', async () => {
  const { id, version } = await openRequest();
  const hr = await signIn('hr');
  await hr.request(`/api/requests/${id}/hr/approve`, { method: 'POST', json: { version } });

  photos.breakIt(true);
  assert.deepEqual(await runPhotoStep(), ['waiting'], 'a 500 is our fault, not the photo\'s');
  const stillWaiting = await prisma.cardRequest.findUniqueOrThrow({ where: { id }, select: { status: true } });
  assert.equal(stillWaiting.status, RequestStatus.CARD_BUILDING, 'the request keeps its place in the queue');
  assert.equal(await prisma.photoAsset.count({ where: { requestId: id, kind: PhotoKind.EDITED } }), 0);
  photos.breakIt(false);
});

test('IT sends a card back instead of printing one whose photo came out wrong', async () => {
  const { id, version } = await openRequest();
  const hr = await signIn('hr');
  await hr.request(`/api/requests/${id}/hr/approve`, { method: 'POST', json: { version } });
  await runPhotoStep();

  const ready = await prisma.cardRequest.findUniqueOrThrow({ where: { id }, select: { version: true } });
  const it = await signIn('it');
  const back = await it.request(`/api/requests/${id}/it/return`, { method: 'POST', json: { version: ready.version, reason: 'The cut-out took part of the ear.', returnTo: 'COORDINATOR' } });
  assert.equal(back.status, 200, JSON.stringify(back.body));
  assert.equal(back.body.item.status, RequestStatus.RETURNED);
  assert.match(back.body.item.returnReason, /took part of the ear/);

  // A return still needs a reason: nobody should have to guess why a card came back.
  const second = await openRequest('1002');
  await hr.request(`/api/requests/${second.id}/hr/approve`, { method: 'POST', json: { version: second.version } });
  await runPhotoStep();
  const readySecond = await prisma.cardRequest.findUniqueOrThrow({ where: { id: second.id }, select: { version: true } });
  const noReason = await it.request(`/api/requests/${second.id}/it/return`, { method: 'POST', json: { version: readySecond.version, returnTo: 'HR' } });
  assert.equal(noReason.status, 400, JSON.stringify(noReason.body));
});

/// Every photo is accepted now, whatever its size or shape, and the card crops it (owner's
/// instruction, 24 November 2026). A small one is flagged rather than refused.
test('a photo below print resolution is accepted and flagged, and a submit without one is refused', async () => {
  const coordinator = await signIn('coordinator');
  const created = await coordinator.request('/api/requests', { method: 'POST', json: { employeeId: '2002', firstName: 'Omar', lastName: 'Fathy', jobTitleId: people.lifeguardTitle.id, departmentId: people.clubOps.id, staffLevel: 'BLUE_COLLAR' } });

  const noPhotoYet = await coordinator.request(`/api/requests/${created.body.item.id}/submit`, { method: 'POST', json: { version: 1 } });
  assert.equal(noPhotoYet.status, 409, 'a request cannot be submitted without a photo');

  const small = await coordinator.upload(`/api/requests/${created.body.item.id}/photo`, { name: 'small.jpg', type: 'image/jpeg', bytes: await printPhoto(470, 500) });
  assert.equal(small.status, 200, JSON.stringify(small.body));
  assert.equal(small.body.photo.belowPrintSize, true, 'it is accepted, and reported as soft for print');

  const submitted = await coordinator.request(`/api/requests/${created.body.item.id}/submit`, { method: 'POST', json: { version: 1 } });
  assert.equal(submitted.status, 200, 'a small photo does not block the request');
});

test('a returned request can be corrected by its coordinator and sent to HR again', async () => {
  const { id, version } = await openRequest();
  const hr = await signIn('hr');
  const returned = await hr.request(`/api/requests/${id}/hr/return`, { method: 'POST', json: { version, reason: 'The family name is misspelled.' } });
  assert.equal(returned.status, 200, JSON.stringify(returned.body));
  assert.equal(returned.body.item.status, RequestStatus.RETURNED);
  assert.equal(returned.body.item.returnReason, 'The family name is misspelled.');

  const coordinator = await signIn('coordinator');
  const fixed = await coordinator.request(`/api/requests/${id}`, { method: 'PATCH', json: { version: returned.body.item.version, lastName: 'Ahmed-Fouad' } });
  assert.equal(fixed.status, 200, JSON.stringify(fixed.body));
  assert.equal(fixed.body.item.lastName, 'Ahmed-Fouad');
  assert.equal(fixed.body.item.status, RequestStatus.RETURNED, 'an edit does not move the request');
  assert.equal(fixed.body.item.returnReason, 'The family name is misspelled.', 'the reason stays visible while it is still returned');

  const resubmitted = await coordinator.request(`/api/requests/${id}/submit`, { method: 'POST', json: { version: fixed.body.item.version } });
  assert.equal(resubmitted.status, 200, JSON.stringify(resubmitted.body));
  assert.equal(resubmitted.body.item.status, RequestStatus.PENDING_HR);

  const edit = await prisma.requestEvent.findFirst({ where: { requestId: id, action: 'REQUEST_EDITED' } });
  assert.ok(edit, 'the correction is audited');
  assert.equal((edit!.beforeData as Record<string, unknown>)['lastName'], 'Ahmed');
  assert.equal((edit!.afterData as Record<string, unknown>)['lastName'], 'Ahmed-Fouad');
});
