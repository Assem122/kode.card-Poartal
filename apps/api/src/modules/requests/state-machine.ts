export type Role = 'COORDINATOR' | 'HR' | 'MARKETING' | 'IT' | 'ADMIN' | 'SYSTEM';
/// CARD_BUILDING and BUILD_FAILED are in use again, with new meanings, since the photo step became
/// automatic (owner's instruction, 26 November 2026). CARD_BUILDING now means "the photo is being
/// prepared" and BUILD_FAILED means "it could not be prepared, HR please look". They were already
/// in the database enum, which is why no migration was needed to bring this in.
export type Status = 'DRAFT' | 'PENDING_HR' | 'RETURNED' | 'PENDING_MARKETING' | 'CARD_BUILDING' | 'BUILD_FAILED' | 'READY_TO_PRINT' | 'PRINTED';

const allowed: Partial<Record<Status, Partial<Record<Role, Status[]>>>> = {
  DRAFT: { COORDINATOR: ['PENDING_HR'] },
  RETURNED: { COORDINATOR: ['PENDING_HR'] },
  // HR's Approve no longer hands the card to a person. It goes to CARD_BUILDING, where the worker
  // prepares the photo, and from there straight into IT's queue. This is the whole point of the
  // 26 November 2026 change: a photo HR approves is prepared automatically, and a photo HR rejects
  // is never touched.
  PENDING_HR: { HR: ['RETURNED', 'CARD_BUILDING'] },
  // Only the worker moves a request out of CARD_BUILDING, and only to one of two places: into
  // IT's print queue, or into BUILD_FAILED when the photo could not be prepared. No person has a
  // move from here, so nobody can act on a card whose photo is still half-made. The Admin does
  // inherit both, by the rule below, which is the way out if the worker ever dies mid-photo.
  CARD_BUILDING: { SYSTEM: ['READY_TO_PRINT', 'BUILD_FAILED'] },
  // A photo that could not be prepared waits with HR, who either sends the request back to the
  // coordinator for a better photo or asks for another try once the reason is dealt with. The
  // worker itself may retry, which is how a photo service that was simply down recovers.
  BUILD_FAILED: { HR: ['RETURNED', 'CARD_BUILDING'], SYSTEM: ['CARD_BUILDING'] },
  // Marketing is no longer part of the process at all (owner's instruction, 26 November 2026), so
  // no person has a move from here. PENDING_MARKETING stays in the database enum only because
  // history rows and the odd request from before the change still carry it. The worker moves any
  // such request into CARD_BUILDING, which is the only way out, so none is left behind.
  PENDING_MARKETING: { SYSTEM: ['CARD_BUILDING'] },
  // IT prints, or sends the card back when the prepared photo is not good enough to print. That
  // return is the last pair of eyes on the photo (owner's instruction, 26 November 2026): there is
  // nobody between HR and the printer.
  READY_TO_PRINT: { IT: ['PRINTED', 'RETURNED', 'PENDING_HR'], ADMIN: ['RETURNED'] },
  // A card already printed goes back through the Admin, for a reprint. IT corrects the text
  // before printing instead (see canEditFields).
  PRINTED: { ADMIN: ['RETURNED'] },
};

/// The Admin stands in for any stage, so a request never gets stuck because the person whose turn
/// it is is away (owner's instruction, 24 November 2026). The Admin inherits every move the table
/// above gives to anyone, which means a new move added for a role is covered here too, instead of
/// being listed again and drifting out of step.
function movesFor(role: Role, from: Status): Status[] {
  const byRole = allowed[from] ?? {};
  if (role !== 'ADMIN') return byRole[role] ?? [];
  return [...new Set(Object.values(byRole).flat())];
}

export function canTransition(role: Role, from: Status, to: Status): boolean {
  return movesFor(role, from).includes(to);
}

/// Who may change the card's text fields without moving the request.
///
/// The coordinator who still owns the request, while it is a draft or has been returned to them.
/// HR while it is with HR, and IT while it is waiting to print — each behind the Admin's own
/// switch, checked in the service, which is what knows the portal settings.
///
/// IT was originally kept out of this altogether (architecture 18.2): a mistake found at the
/// printer had to go back through the Admin. The owner asked on 25 November 2026 for IT to be
/// able to correct it directly, which saves a round trip for a misspelt name found at the last
/// moment. Editing stops once the card is PRINTED, because at that point the card exists and the
/// fix is a reprint, not an edit.
export function canEditFields(role: Role, status: Status): boolean {
  // The Admin may correct the card's text at any stage. This is the owner's own rule from
  // 23 November 2026 ("editing card data after submit: Admin only"), widened on 24 November to
  // every status so the Admin is never refused.
  if (role === 'ADMIN') return true;
  if (role === 'COORDINATOR') return status === 'DRAFT' || status === 'RETURNED';
  // HR may correct a small mistake instead of returning the whole request, but only while the
  // request is with HR and only when the Admin has switched it on (addendum v2, section 5). The
  // switch itself is checked in the service, which knows the portal settings.
  if (role === 'HR') return status === 'PENDING_HR';
  // IT may do the same while the card sits in the print queue.
  return role === 'IT' && status === 'READY_TO_PRINT';
}

export function eventForTransition(to: Status): string | null {
  const events: Partial<Record<Status, string>> = {
    PENDING_HR: 'request.submitted',
    READY_TO_PRINT: 'request.ready_to_print',
    RETURNED: 'request.returned',
    PRINTED: 'request.printed',
    // CARD_BUILDING and BUILD_FAILED send no email on purpose. CARD_BUILDING lasts a second or
    // two and emailing about it would be noise; BUILD_FAILED shows up in HR's own queue, with the
    // reason on the request, which is where HR is already looking. Adding either would mean a new
    // branch in the n8n workflow and a new template to write, for nothing anyone asked for.
  };
  return events[to] ?? null;
}
