import assert from 'node:assert/strict';
import test, { after, before, beforeEach } from 'node:test';
import sharp from 'sharp';
import { prisma } from '../../src/db/prisma.js';
import { PortalClient, TEST_PASSWORD, resetDatabase, runPhotoStep, seedPeople, startStubPhotoPrep, startTestServer, type PhotoPrepStub } from './helpers.js';

let server: Awaited<ReturnType<typeof startTestServer>>;
let people: Awaited<ReturnType<typeof seedPeople>>;
let photos: PhotoPrepStub;

const staffPhoto = () => sharp({ create: { width: 1112, height: 1182, channels: 3, background: '#4a5c6a' } }).jpeg().toBuffer();

before(async () => { server = await startTestServer(); photos = await startStubPhotoPrep(); });
after(async () => { await photos.close(); await server.close(); await prisma.$disconnect(); });
beforeEach(async () => { await resetDatabase(); people = await seedPeople(); });

async function signIn(who: string) {
  const client = new PortalClient(server.baseUrl);
  await client.login(`${who}@example.com`, TEST_PASSWORD);
  return client;
}

/// A card sitting in IT's print queue, with HR's approval and the prepared photo behind it.
///
/// This used to be "a request sitting with Marketing". Marketing is no longer a stage: HR's
/// Approve starts the portal's own photo step and the card arrives in IT's queue (owner's
/// instruction, 26 November 2026). IT's Send back is the return these tests now travel on, and it
/// is the one that matters, because IT is the last person to see the card before it is printed.
async function readyToPrint(employeeId: string) {
  const coordinator = await signIn('coordinator');
  const created = await coordinator.request('/api/requests', { method: 'POST', json: { employeeId, firstName: 'Nour', lastName: 'Salah', jobTitleId: people.coachTitle.id, departmentId: people.clubOps.id, staffLevel: 'WHITE_COLLAR' } });
  const id = created.body.item.id as number;
  await coordinator.upload(`/api/requests/${id}/photo`, { name: 'staff.jpg', type: 'image/jpeg', bytes: await staffPhoto() });
  const submitted = await coordinator.request(`/api/requests/${id}/submit`, { method: 'POST', json: { version: created.body.item.version } });
  const hr = await signIn('hr');
  const approved = await hr.request(`/api/requests/${id}/hr/approve`, { method: 'POST', json: { version: submitted.body.item.version } });
  assert.equal(approved.body.item.status, 'CARD_BUILDING', JSON.stringify(approved.body));
  assert.deepEqual(await runPhotoStep(), ['prepared']);
  const ready = await prisma.cardRequest.findUniqueOrThrow({ where: { id }, select: { version: true, status: true } });
  assert.equal(ready.status, 'READY_TO_PRINT');
  return { coordinator, hr, id, version: ready.version };
}

test('IT can send a card back to HR, and HR sees why', async () => {
  const { id, version } = await readyToPrint('6001');
  const it = await signIn('it');

  const back = await it.request(`/api/requests/${id}/it/return`, { method: 'POST', json: { version, reason: 'The job title is wrong for this person.', returnTo: 'HR' } });
  assert.equal(back.status, 200, JSON.stringify(back.body));
  assert.equal(back.body.item.status, 'PENDING_HR', 'it goes to HR, not to the coordinator');

  const hr = await signIn('hr');
  const queue = await hr.request('/api/requests');
  const item = (queue.body.items as { id: number; returnReason: string | null }[]).find((row) => row.id === id);
  assert.ok(item, 'it is back in HR\'s queue');
  assert.equal(item.returnReason, 'The job title is wrong for this person.', 'HR sees the note, not just the request');

  // HR can then approve it again, and the note is cleared as it moves on.
  const again = await hr.request(`/api/requests/${id}/hr/approve`, { method: 'POST', json: { version: back.body.item.version } });
  assert.equal(again.status, 200);
  assert.equal(again.body.item.status, 'CARD_BUILDING');
  assert.equal(again.body.item.returnReason, null, 'an old note does not follow a request that moved on');
});

test('IT can send a card back to the coordinator for a better photo', async () => {
  const { coordinator, id, version } = await readyToPrint('6002');
  const it = await signIn('it');

  const back = await it.request(`/api/requests/${id}/it/return`, { method: 'POST', json: { version, reason: 'The photo is too dark to use.', returnTo: 'COORDINATOR' } });
  assert.equal(back.status, 200, JSON.stringify(back.body));
  assert.equal(back.body.item.status, 'RETURNED');

  const mine = await coordinator.request('/api/requests');
  const item = (mine.body.items as { id: number; returnReason: string | null }[]).find((row) => row.id === id);
  assert.equal(item?.returnReason, 'The photo is too dark to use.');
});

test('leaving the target out still returns to the coordinator, as it always did', async () => {
  const { id, version } = await readyToPrint('6003');
  const it = await signIn('it');
  const back = await it.request(`/api/requests/${id}/it/return`, { method: 'POST', json: { version, reason: 'Needs a new photo.' } });
  assert.equal(back.body.item.status, 'RETURNED');
});

test('a target the workflow does not allow is refused, not quietly redirected', async () => {
  const coordinator = await signIn('coordinator');
  const created = await coordinator.request('/api/requests', { method: 'POST', json: { employeeId: '6004', firstName: 'Omar', lastName: 'Hany', jobTitleId: people.coachTitle.id, departmentId: people.clubOps.id, staffLevel: 'MANAGER' } });
  const id = created.body.item.id as number;
  await coordinator.upload(`/api/requests/${id}/photo`, { name: 'staff.jpg', type: 'image/jpeg', bytes: await staffPhoto() });
  const submitted = await coordinator.request(`/api/requests/${id}/submit`, { method: 'POST', json: { version: created.body.item.version } });

  // HR sending a request "back" to HR is not a move anybody has.
  const hr = await signIn('hr');
  const nowhere = await hr.request(`/api/requests/${id}/hr/return`, { method: 'POST', json: { version: submitted.body.item.version, reason: 'Nowhere to go.', returnTo: 'HR' } });
  // A refused workflow move is a 409 throughout this API, the same code as any other move the
  // state machine does not have.
  assert.equal(nowhere.status, 409, JSON.stringify(nowhere.body));
  assert.equal(nowhere.body.error.code, 'INVALID_TRANSITION');

  const unchanged = await prisma.cardRequest.findUniqueOrThrow({ where: { id }, select: { status: true } });
  assert.equal(unchanged.status, 'PENDING_HR', 'the request did not move');
});

test('a returned request is not stuck: the coordinator corrects it, replaces the photo and sends it again', async () => {
  const { coordinator, id, version } = await readyToPrint('6005');
  const it = await signIn('it');
  const back = await it.request(`/api/requests/${id}/it/return`, { method: 'POST', json: { version, reason: 'Wrong employee ID and a dark photo.', returnTo: 'COORDINATOR' } });
  assert.equal(back.body.item.status, 'RETURNED');

  const edited = await coordinator.request(`/api/requests/${id}`, { method: 'PATCH', json: { version: back.body.item.version, employeeId: '6105' } });
  assert.equal(edited.status, 200, `the coordinator can edit a returned request: ${JSON.stringify(edited.body)}`);
  // Every staff ID carries the `ID#` prefix now, whatever was typed.
  assert.equal(edited.body.item.employeeId, 'ID#6105');

  const newPhoto = await coordinator.upload(`/api/requests/${id}/photo`, { name: 'better.jpg', type: 'image/jpeg', bytes: await staffPhoto() });
  assert.equal(newPhoto.status, 200, 'the photo can be replaced while it is back with them');

  const current = await prisma.cardRequest.findUniqueOrThrow({ where: { id }, select: { version: true } });
  const sent = await coordinator.request(`/api/requests/${id}/submit`, { method: 'POST', json: { version: current.version } });
  assert.equal(sent.status, 200, `and sent again: ${JSON.stringify(sent.body)}`);
  assert.equal(sent.body.item.status, 'PENDING_HR');
  assert.equal(sent.body.item.returnReason, null, 'the note is cleared once it has been acted on');
});
