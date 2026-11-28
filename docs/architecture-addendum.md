# Architecture addendum: configurable workflow and post-build corrections

This addendum records the owner's updated requirements for the implementation. It supplements the supplied PDF for the following decisions.

## Configurable operations

The Admin console owns the shared notification mailbox, Admin recipient, sender address, workflow endpoints, notification rules, and the settings explicitly exposed by the portal. These values are stored in the database and edited through a role-protected settings API. SMTP credentials and HMAC/internal secrets remain in deployment secrets; the UI never displays secret values, and only a separate secret-rotation action may replace them. Workflow event names and server-owned payload fields are fixed contract values and cannot be edited in the UI.

## IT correction after card generation

After `READY_TO_PRINT`, IT may make limited corrections to card-visible employee data when correcting a production issue. The correction endpoint accepts only the allow-listed printed fields, requires a reason, uses optimistic locking, writes an audit event with before/after snapshots and actor, and requests a new PDF build. IT may not change department ownership, request status, roles, mail settings, workflow URLs, photo approval, or workflow/rebuild controls. A corrected request returns to `CARD_BUILDING` through the single transition function and becomes printable again only after a successful new build.

This narrow exception replaces the original blanket prohibition on IT editing. All other least-privilege rules from the architecture remain in force.

## Storage

The database stores the employee-card input fields and a versioned JSON snapshot used to render/rebuild the card. It does not store a redundant card image. The final PDF is an optional generated print artifact held in private application storage and accessed only through authorized print/archive endpoints.

## Phase plan update

The build may proceed end to end for a reviewable first version, while keeping contract, auth, request lifecycle, template, workflow integration, and hardening work in distinct implementation milestones. Local/stub credentials are used until the owner supplies real company values.
