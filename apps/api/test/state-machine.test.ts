import assert from 'node:assert/strict';
import test from 'node:test';
import { canEditFields, canTransition } from '../src/modules/requests/state-machine.js';

test('HR approves into the photo step, not to a person', () => {
  assert.equal(canTransition('HR', 'PENDING_HR', 'CARD_BUILDING'), true);
  assert.equal(canTransition('HR', 'PENDING_HR', 'RETURNED'), true);
  assert.equal(canTransition('HR', 'PENDING_HR', 'DRAFT'), false);
  assert.equal(canTransition('HR', 'PENDING_HR', 'PENDING_MARKETING'), false, 'Marketing is no longer a stage');
  assert.equal(canTransition('HR', 'PENDING_HR', 'READY_TO_PRINT'), false, 'the photo step is not skippable');
});

test('only the portal itself moves a request out of the photo step', () => {
  assert.equal(canTransition('SYSTEM', 'CARD_BUILDING', 'READY_TO_PRINT'), true);
  assert.equal(canTransition('SYSTEM', 'CARD_BUILDING', 'BUILD_FAILED'), true);
  for (const role of ['COORDINATOR', 'HR', 'MARKETING', 'IT'] as const) {
    assert.equal(canTransition(role, 'CARD_BUILDING', 'READY_TO_PRINT'), false, `${role} must not act on a half-made photo`);
  }
  // The Admin inherits the worker's moves, which is the way out if the worker dies mid-photo.
  assert.equal(canTransition('ADMIN', 'CARD_BUILDING', 'READY_TO_PRINT'), true);
});

test('a photo that could not be prepared waits with HR, and can be tried again', () => {
  assert.equal(canTransition('HR', 'BUILD_FAILED', 'CARD_BUILDING'), true, 'HR asks for another try');
  assert.equal(canTransition('HR', 'BUILD_FAILED', 'RETURNED'), true, 'or sends it back for a new photo');
  assert.equal(canTransition('SYSTEM', 'BUILD_FAILED', 'CARD_BUILDING'), true, 'the worker may retry it too');
  assert.equal(canTransition('HR', 'BUILD_FAILED', 'READY_TO_PRINT'), false, 'a card is never printed from a photo that failed');
  assert.equal(canTransition('IT', 'BUILD_FAILED', 'PRINTED'), false);
});

test('IT prints a ready card, or sends it back instead', () => {
  assert.equal(canTransition('IT', 'READY_TO_PRINT', 'PRINTED'), true);
  // IT is the last pair of eyes on the prepared photo now that Marketing is gone, so IT may send
  // a card back rather than print one it can see is wrong (owner's instruction, 26 Nov 2026).
  assert.equal(canTransition('IT', 'READY_TO_PRINT', 'RETURNED'), true);
  assert.equal(canTransition('IT', 'READY_TO_PRINT', 'PENDING_HR'), true, 'back to HR when the details are wrong');
  assert.equal(canTransition('IT', 'PENDING_HR', 'PRINTED'), false);
  assert.equal(canTransition('IT', 'PRINTED', 'RETURNED'), false, 'a printed card is the Admin\'s to reissue');
});

test('the coordinator edits a draft or returned request, and HR only while the card is with HR', () => {
  assert.equal(canEditFields('COORDINATOR', 'DRAFT'), true);
  assert.equal(canEditFields('COORDINATOR', 'RETURNED'), true);
  assert.equal(canEditFields('COORDINATOR', 'PENDING_HR'), false, 'the coordinator loses the data once HR has it');
  assert.equal(canEditFields('HR', 'PENDING_HR'), true, 'HR may correct instead of returning, when the Admin allows it');
  assert.equal(canEditFields('HR', 'PENDING_MARKETING'), false, 'HR only edits while the card is with HR');
  for (const role of ['MARKETING', 'IT', 'SYSTEM'] as const) {
    assert.equal(canEditFields(role, 'RETURNED'), false, `${role} must not edit card data`);
    assert.equal(canEditFields(role, 'PENDING_HR'), false, `${role} must not edit card data`);
  }
  // The Admin corrects a request at any stage, including ones nobody else may touch (owner's
  // instruction, 24 November 2026).
  for (const status of ['DRAFT', 'RETURNED', 'PENDING_HR', 'PENDING_MARKETING', 'READY_TO_PRINT', 'PRINTED'] as const) {
    assert.equal(canEditFields('ADMIN', status), true, `the Admin may edit at ${status}`);
  }
});

test('the Admin inherits every move any role has, so no request is stuck waiting for one person', () => {
  assert.equal(canTransition('ADMIN', 'PENDING_HR', 'CARD_BUILDING'), true, 'approve in HR\'s place');
  assert.equal(canTransition('ADMIN', 'PENDING_HR', 'RETURNED'), true, 'return in HR\'s place');
  assert.equal(canTransition('ADMIN', 'READY_TO_PRINT', 'PRINTED'), true, "print in IT's place");
  assert.equal(canTransition('ADMIN', 'PRINTED', 'RETURNED'), true, 'send a misprint back for a reprint');
  // Inheriting every move does not invent moves nobody has.
  assert.equal(canTransition('ADMIN', 'PENDING_HR', 'PRINTED'), false, 'no skipping straight to printed');
  assert.equal(canTransition('ADMIN', 'DRAFT', 'READY_TO_PRINT'), false, 'no skipping HR and the photo step');
  // The other roles keep their own limits.
  assert.equal(canTransition('HR', 'PENDING_MARKETING', 'CARD_BUILDING'), false, 'only the portal adopts an old Marketing request');
  assert.equal(canTransition('IT', 'PRINTED', 'RETURNED'), false);
});

test('the Admin can return a card that is waiting to print', () => {
  assert.equal(canTransition('ADMIN', 'READY_TO_PRINT', 'RETURNED'), true);
});

test('Marketing has no part in the process: nobody moves a request into or out of its old queue except the portal', () => {
  // Nothing new ever arrives there.
  assert.equal(canTransition('HR', 'PENDING_HR', 'PENDING_MARKETING'), false);
  assert.equal(canTransition('ADMIN', 'PENDING_HR', 'PENDING_MARKETING'), false);
  // The retired role has no move anywhere, at any stage.
  for (const from of ['DRAFT', 'PENDING_HR', 'RETURNED', 'PENDING_MARKETING', 'CARD_BUILDING', 'BUILD_FAILED', 'READY_TO_PRINT', 'PRINTED'] as const) {
    for (const to of ['PENDING_HR', 'RETURNED', 'CARD_BUILDING', 'READY_TO_PRINT', 'PRINTED'] as const) {
      assert.equal(canTransition('MARKETING', from, to), false, `MARKETING must not move ${from} to ${to}`);
    }
  }
  // A request left in the old queue is not stranded: the portal puts it on the automatic path.
  assert.equal(canTransition('SYSTEM', 'PENDING_MARKETING', 'CARD_BUILDING'), true);
  assert.equal(canTransition('SYSTEM', 'PENDING_MARKETING', 'READY_TO_PRINT'), false, 'and it still gets its photo prepared');
});
