/**
 * The portal's half of the conversation with the photo-prep service.
 *
 * The service itself is Python and is tested by running it; what is tested here is how the portal
 * reads its answers, because that is what decides whether a photo is refused at upload, retried
 * later, or sent to the printer. A real HTTP server stands in for the service, on a port the
 * operating system picks, so the client's own fetch, status handling and header reading are
 * exercised rather than mocked away.
 *
 * The stand-in has to be listening, and PHOTO_PREP_URL has to point at it, before the client is
 * imported: the API reads and validates its configuration once, when it loads. That is why the
 * client is pulled in with a dynamic import at the bottom of this preamble rather than with a
 * normal import at the top.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

type Answer = { status: number; headers?: Record<string, string>; body: string | Buffer };
/// What the stand-in service answers next. Each test sets its own.
let answer: (path: string, body: Buffer) => Answer = () => ({ status: 500, body: '{}' });

const server = createServer((request, response) => {
  const chunks: Buffer[] = [];
  request.on('data', (chunk: Buffer) => chunks.push(chunk));
  request.on('end', () => {
    const reply = answer(request.url ?? '', Buffer.concat(chunks));
    response.writeHead(reply.status, reply.headers ?? { 'Content-Type': 'application/json' });
    response.end(reply.body);
  });
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address() as AddressInfo;
process.env.PHOTO_PREP_URL = `http://127.0.0.1:${port}`;

const { checkPhoto, preparePhoto, PhotoPrepRejected, PhotoPrepUnavailable } =
  await import('../src/modules/requests/photo-prep.client.js');

test.after(() => { server.close(); });

const photo = Buffer.from('not really a photo, but the client never looks inside it');

test('a usable photo comes back with its warnings and nothing else', async () => {
  answer = (path, body) => {
    assert.equal(path, '/check');
    assert.equal(body.length, photo.length, 'the bytes reach the service unchanged');
    return { status: 200, body: JSON.stringify({ ok: true, problems: [], warnings: ['It may look a little soft in print.'], metrics: { sharpness: 180.4 } }) };
  };
  const check = await checkPhoto(photo);
  assert.equal(check.ok, true);
  assert.deepEqual(check.warnings, ['It may look a little soft in print.']);
  assert.equal(check.metrics['sharpness'], 180.4);
});

test('a photo no card can be printed from comes back with the reasons, not an error', async () => {
  // `/check` answering 200 with ok:false is the normal case for a bad photo: the service did its
  // job perfectly well. It is the portal that then decides to refuse the upload.
  answer = () => ({ status: 200, body: JSON.stringify({ ok: false, problems: ['More than one person is in that photo.'], warnings: [], metrics: {} }) });
  const check = await checkPhoto(photo);
  assert.equal(check.ok, false);
  assert.deepEqual(check.problems, ['More than one person is in that photo.']);
});

test('an answer that is not the shape we expect is a fault, not an approved photo', async () => {
  // The dangerous failure would be reading a missing `ok` as "fine" and printing the card.
  answer = () => ({ status: 200, body: JSON.stringify({ status: 'ok' }) });
  await assert.rejects(checkPhoto(photo), (error: unknown) => error instanceof PhotoPrepUnavailable);
  answer = () => ({ status: 200, body: 'not json at all' });
  await assert.rejects(checkPhoto(photo), (error: unknown) => error instanceof PhotoPrepUnavailable);
});

test('the prepared photo arrives with its measurements', async () => {
  answer = (path) => {
    assert.equal(path, '/prepare');
    return {
      status: 200,
      headers: { 'Content-Type': 'image/jpeg', 'X-Photo-Meta': JSON.stringify({ headWidth: 420, gamma: 0.82, scale: 1.09, width: 960, height: 1280 }) },
      body: Buffer.from([0xff, 0xd8, 0xff, 0x00]),
    };
  };
  const prepared = await preparePhoto(photo);
  assert.equal(prepared.buffer.length, 4);
  assert.equal(prepared.meta.width, 960);
  assert.equal(prepared.meta.gamma, 0.82);
});

test('measurements we cannot read are dropped, because the picture is what matters', async () => {
  answer = () => ({ status: 200, headers: { 'Content-Type': 'image/jpeg', 'X-Photo-Meta': '{broken' }, body: Buffer.from([0xff, 0xd8]) });
  const prepared = await preparePhoto(photo);
  assert.equal(prepared.buffer.length, 2);
  assert.deepEqual(prepared.meta, {});
});

test('a photo the service refuses is a rejection; a service fault is not', async () => {
  // 422 is the service saying "this photo cannot be used". Trying again would fail the same way,
  // so the job must fail the request instead of queueing it again.
  answer = () => ({ status: 422, body: JSON.stringify({ error: 'Nobody could be separated from the background in that photo.' }) });
  await assert.rejects(preparePhoto(photo), (error: unknown) => {
    assert.ok(error instanceof PhotoPrepRejected);
    assert.match((error as Error).message, /separated from the background/);
    return true;
  });

  // 500 is our own side of the line, and is worth another go in a minute.
  answer = () => ({ status: 500, body: 'a proxy error page, not even JSON' });
  await assert.rejects(preparePhoto(photo), (error: unknown) => error instanceof PhotoPrepUnavailable);

  // And an answer that is not an image at all must never be stored as the card photo.
  answer = () => ({ status: 200, headers: { 'Content-Type': 'text/html' }, body: '<html>a sign-in page</html>' });
  await assert.rejects(preparePhoto(photo), (error: unknown) => error instanceof PhotoPrepUnavailable);

  answer = () => ({ status: 200, headers: { 'Content-Type': 'image/jpeg' }, body: Buffer.alloc(0) });
  await assert.rejects(preparePhoto(photo), (error: unknown) => error instanceof PhotoPrepUnavailable);
});

test('an error page is never quoted back to a person as the reason', async () => {
  answer = () => ({ status: 422, headers: { 'Content-Type': 'text/html' }, body: '<html><h1>502 Bad Gateway</h1></html>' });
  await assert.rejects(preparePhoto(photo), (error: unknown) => {
    assert.ok(error instanceof PhotoPrepRejected);
    // The person is told something they can act on, not shown markup.
    assert.doesNotMatch((error as Error).message, /</);
    return true;
  });
});
