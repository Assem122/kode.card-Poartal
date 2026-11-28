# Decisions

## Phase 0

- **Workspace:** npm workspaces keep frontend, API, worker, and shared contracts in one repository while preserving clear package boundaries. No extra package manager is required.
- **Database service:** PostgreSQL is included. Redis is omitted because the binding project architecture calls for PostgreSQL and does not require Redis for the Phase 0 workflow; rate-limit persistence can be revisited if multi-instance deployment needs it.
- **Same-origin deployment:** nginx serves the React app on host port 80 and proxies `/api` and `/health` to Express on the same IP and port. `APP_PORT` can change the host port. Internal n8n/Gotenberg traffic uses a private Docker network.
- **Prisma:** pin both `prisma` and `@prisma/client` to 7.10.1 and use the Prisma 7 config/adapter setup, matching the supplied project instructions.
- **UI language:** English, with responsive layout. Arabic and RTL can follow once the initial workflow is stable.
- **No inferred business API:** schemas, database domain model, and permissions are deferred to the architecture's contract/auth phases instead of guessing at the PDF details.
- **Prisma 7 dependency workarounds:** lock `signal-exit` 3.0.7 and `confbox` 0.3.1 for compatibility with the installed Prisma 7.10.1 CLI dependency tree. Keep the pins until the upstream lock resolves cleanly.
- **Prisma runtime dependency:** include `effect` 3.20.0 and `@prisma/debug` 7.10.1 because they were missing from the initial package installation for Prisma 7.10.1.
- **Development server:** use nodemon to restart the API on TypeScript file changes, as requested by the owner.
- **Password hashing:** Argon2id is used to match the authentication architecture.
- **PDF validation:** `pdf-lib` validates magic bytes, page count and card page dimensions before a generated print file is accepted.
- **Multipart uploads:** Multer handles bounded in-memory multipart requests; uploaded artifacts are written under private storage, never a public web directory.
- **Secrets:** `.env.example` contains local placeholders only; production must supply unique secrets through the deployment environment.

## Phase A (23 November 2026)

- **Two photo versions, full resolution:** `PhotoAsset` rows (ORIGINAL, EDITED) replace the single
  `photoPath` column. Uploads are re-encoded to strip EXIF but are no longer resized, because the
  old 470 x 500 output printed below 300 DPI and left Marketing without a quality original. Cropping
  happens when the card is rendered.
- **One open request per employee:** a partial unique index on `employeeId` where the status is not
  `PRINTED`. Printed cards stay in the archive, so a later card for the same person is allowed.
- **Outbox lease instead of a stuck PROCESSING row:** a claimed notification is leased for five
  minutes by moving `availableAt` forward; an expired lease is picked up again. Retry waits follow
  architecture 9.1 (1 min, 5 min, 15 min, 1 h, then 6 h) with eight attempts.
- **Editing rights:** the IT correction endpoint is removed. Only the coordinator who owns a draft
  or returned request may edit its fields, through `PATCH /requests/:id`, which runs inside
  `transition()` so the lock, the audit row and the snapshot stay consistent.
- **Rate limits in configuration:** `RATE_LIMIT_*` variables, with the architecture's values as
  defaults, so the pilot can tune them and the test suite can sign in repeatedly.
- **Sessions:** `rolling: true` with a 30-minute idle cookie plus a 12-hour absolute cap held in
  the session record (architecture 6.1).
- **Storage paths:** files are stored as keys relative to `UPLOAD_DIR` and resolved to absolute
  paths through `utils/storage.ts`, which also refuses any key that escapes the upload root. A
  relative `UPLOAD_DIR` previously broke photo and PDF downloads outside Docker.
- **Lockfile platforms:** the web workspace declares both Linux Rollup binaries
  (`@rollup/rollup-linux-x64-gnu` and `-musl`) as optional dependencies, so `npm ci` produces a
  working build on Windows, on Alpine in Docker and on a plain Linux machine.

## Phase B — the card design and the theme

- **One card renderer for the screen and the printer:** `packages/card-template` draws the card as
  an SVG and is used by the portal preview and by the print HTML that Gotenberg turns into a PDF.
  The alternative, drawing the preview in HTML and the print file separately, is how previews and
  printed cards drift apart.
- **Text stays vector:** names, job titles and the employee ID are real text in the SVG, with
  Montserrat embedded as a woff2 subset, so printing does not depend on a font being installed and
  the output does not pixelate. Text is measured with advance-width tables generated from the font
  files, which works the same in Node and in the browser without a canvas.
  The subset covers basic Latin only: it has no Arabic and no accented letters. A name outside that
  set would not print correctly, so the card fields stay in English for now.
- **Colours are a rule, not a column:** `LevelColorRule` maps each staff level to a front template
  and a back colour, with the four agreed defaults inserted by the migration. The Admin console
  edits the rules.
- **The colours travel with the request:** when a card is submitted for HR review, the resolved
  pair is copied onto the request (`frontTemplate`, `backColor`). A later rule change never repaints
  a card that is already being reviewed or printed; the test
  `apps/api/test/db/card-colors.test.ts` holds that rule in place.
- **Staff levels are an enum:** `BLUE_COLLAR`, `WHITE_COLLAR`, `SUPERVISOR_SENIOR`, `MANAGER`. The
  old free-text level is converted by the migration, so a typed level cannot reach a card.
- **One set of theme tokens:** every colour in the web app is a CSS variable defined once for light
  and once for dark. Dark mode follows the operating system and can be overridden with the switch in
  the topbar, which stores the choice in that browser. No Tailwind, no component library.
- **IPv6 and rate limits:** the login and upload limiters key through `ipKeyGenerator`, so a visitor
  with a large IPv6 range cannot walk around a limit one address at a time.

## Phase C — roles and screens

- **Job titles are rows, not free text:** `JobTitle` belongs to one department, and a request
  carries `jobTitleId` plus the title's text. The text is copied so a later rename never changes a
  card that is already printed, and the server refuses a title from another department.
- **The coordinator's four steps:** HR Review, Marketing Review, Sent to Print, Printed, shown as a
  tracker and a coloured pill. Draft, Returned and the retired build statuses are shown as what
  they mean for the coordinator rather than as database names.
- **HR edits behind a switch:** `hrMayEdit` in the Admin settings. With it on, HR corrects a
  request in place through `PATCH /requests/:id/hr` (audited as `HR_EDITED`, no status change);
  with it off, the only way back is a return. The owner can decide later which they keep, without
  a code change.
- **Marketing's Send is its own click:** uploading the retouched photo and sending the card on are
  separate actions, so a photo can be replaced as often as needed. Send is refused until an edited
  photo exists.
- **The PDF is built when IT asks for it:** `POST /requests/print-file` takes up to 50 card ids and
  returns one PDF; `GET /requests/:id/print` returns one card. Nothing is stored, so the file
  always matches the data in the portal and the database keeps employee data only, as the owner
  asked. The old build pipeline is retired with it: no `CARD_BUILDING` or `BUILD_FAILED`, no
  internal `build-data`/`card-file` endpoints, no WF4, and no stored `finalPdfPath`.
- **Gotenberg stays the renderer:** the API posts the print HTML to Gotenberg (headless Chromium)
  and validates the result with pdf-lib before it reaches the browser: two pages per card, each the
  size of a card with bleed. A bad render is a 502, never a bad print.


## Phase D — email settings, workflows and the Admin dashboard

- **One address per stage, one mailbox sending:** the single `groupMailbox` is replaced by
  `recipients.hr`, `recipients.marketing`, `recipients.it` and `recipients.admin`, saved in the
  Admin console. `mailFrom` is the one Microsoft 365 shared mailbox everything is sent from.
  Settings saved before this phase are read as the old shared address for HR, Marketing and IT and
  the old Admin address for Admin, so an existing portal keeps mailing the same people until the
  Admin splits them up.
- **Addresses travel with the event:** every outbox row carries `delivery.recipients` and
  `delivery.mailFrom`, so the workflow never has to ask the portal who to email, and a change in
  the Admin console applies to the next event without touching n8n. The n8n variables
  `MAIL_TO_HR`, `MAIL_TO_MARKETING`, `MAIL_TO_IT`, `MAIL_TO_ADMIN` and `MAIL_FROM` are only a
  fallback for a portal whose settings are still empty. No credential is ever in a payload.
- **A stage with no address is visible, not silent:** the Admin dashboard names the stages that
  have no address yet, and WF1 fails the event rather than guessing, so the outbox keeps it and
  the Admin can send it once the address is filled in.
- **Retry is requeue, not resend:** the Admin console puts a failed outbox row back to `PENDING`
  with `attempts` reset, and the worker does the sending as always. Nothing is emailed inside a
  web request, and an email that already went out cannot be sent twice (409).
- **WF4 is gone from the repository, not just unused:** the card-builder workflow file is deleted,
  and the duplicated `docker/n8n/` copy of the workflows is removed. `infra/n8n/workflows/` is the
  only place the three live workflows live, and the one-off `prepare-workflows.mjs` patch script
  is deleted too, so nobody can re-apply the old shared-mailbox code over these files. WF2 no longer watches the retired build statuses, and
  chases each stage at its own address, escalating anything over five days to the Admin.

## Build-order fix (24 Nov 2026)

`packages/card-template` was added in Phase B, but three places still assumed the only package was
`packages/shared`:

- the root `build` script built `@kode/shared` before `@kode/card-template`, even though `shared`
  imports `STAFF_LEVELS` and the colour defaults from it. On a machine that had never built
  `card-template` the compiler had no `dist` to read and failed with TS2307.
- `apps/api/package.json` imported `@kode/card-template` without declaring it. A workspace install
  links every package into the root `node_modules`, so it resolved anyway, which is why this went
  unnoticed.
- all three Dockerfiles copied only `packages/shared` and left `@kode/card-template` out of
  `npm ci`, so an image build would have failed the same way.

Fixed by building `card-template` first, declaring the dependency, and copying and installing the
package in the api, worker and web images. Verified with `rm -rf */dist` followed by a full
`npm run build`, plus lint and the 15 unit tests.

## Recovering the Admin password (24 Nov 2026)

`prisma/seed.ts` creates the first Admin with an `upsert` whose `update` branch deliberately leaves
`passwordHash` alone, so re-running the seed cannot overwrite a password that someone has since
changed. The cost is that a forgotten Admin password locked you out entirely, with "Email or
password is incorrect." and no way back in.

Added `npm run db:reset-admin`, which sets one Admin account's password and creates the account if
it is missing. It takes the email and password as arguments, or falls back to `INITIAL_ADMIN_EMAIL`
and `INITIAL_ADMIN_PASSWORD`, and enforces the same 12 character minimum as the Admin user form. It
is a command-line script only, never an HTTP route, so it needs shell access to the container.
Verified against a fresh database: re-seeding left the old password in place, the script replaced it,
and `POST /api/auth/login` then returned 200 for the new password.

## Adding a user was broken (fixed 24 Nov 2026)

`POST /admin/users` spread the parsed request body straight into `prisma.user.create`:

```ts
await tx.user.create({ data: { ...input, email: input.email.toLowerCase(), passwordHash }, ... })
```

`input` still held the plain `password` field, which is not a column on `User`, so Prisma refused the
call with "Unknown argument `password`" and the error handler turned that into a 500 INTERNAL_ERROR.
Adding a user from Admin had therefore never worked. The sibling `PATCH /admin/users/:id` builds its
update object field by field, so it was never affected.

Fixed by taking the password out of the object before writing the rest. Covered by
`test/db/admin-users.test.ts`, which creates a user, checks the email is lower-cased, checks the
stored hash is argon2id and not the typed password, signs in as the new user, checks the audit row,
and checks the refusals for a duplicate email, a password under 12 characters and a non-Admin caller.

Lesson for this codebase: never spread a parsed body into a Prisma write. Validation schemas carry
fields that are not columns, and the mismatch only shows up at runtime.

## Signing out was hard to find (24 Nov 2026)

The only way out was the profile card at the very bottom of the sidebar, whose "Sign out" label was
set at 9px. Worse, the sidebar is a fixed-height flex column with no scrolling, so on a laptop screen
around 600px tall the card sat below the fold with no way to reach it, and the top bar's user block
ended in a chevron that suggested a menu and did nothing.

Changes:
- A labelled **Sign out** button in the top bar, on every page and every role, replacing the dead
  chevron. Both it and the sidebar card call one `signOut` handler.
- `.sidebar` gained `overflow-y:auto`, so its bottom is always reachable on a short screen.
- The sidebar's "Sign out" label went from 9px to 12.5px.
- On a phone the top bar had run out of room and the avatar overlapped the new button, so it could be
  seen but not tapped. The avatar is hidden there, the theme switch is smaller, and the breadcrumb
  truncates. Measured at 390px wide: the controls now fit with no overlap.

Checked in a real browser at 1440x900, at 1440x600 for the short-screen case, and on an iPhone 13
viewport, where pressing the new button signed out and returned to the login page.

## Four fixes from the owner's first real use (24 Nov 2026)

**The queue thumbnail cropped differently from the printed card.** `card-svg.ts` places the photo
with `preserveAspectRatio="xMidYMin slice"`: it fills a 47:50 box and anchors the top, so the head
stays. The thumbnail was 38x42 with a plain `object-fit:cover`, which centres, so it cut the top of
the head off and showed something the card does not. It now uses the card's own 47:50 ratio and
`object-position:50% 0`, which is the CSS equivalent of `xMidYMin slice`.

**Six `window.prompt` calls became one dialog.** A browser prompt cannot label more than one field,
cannot show the rule a value must follow, cannot be styled, and can be switched off by the person
using the browser, which silently breaks the action. `components/PromptDialog.tsx` replaces them all:
the HR return reason, the Marketing "photo unusable" reason, and the Admin's rename department,
rename job title, edit account and reset password. `ReasonDialog` is the one-textarea case. A failed
save shows its message inside the dialog and keeps what was typed, instead of closing and dropping
the text.

**The return reason never reached the coordinator.** It was saved on `CardRequest.returnReason` and
sent in the email, and `GET /requests` already returned it, but no screen drew it. The coordinator
now sees a "Needs changes" note on the returned request. Resubmitting clears it, so an old message
cannot linger on a fixed request.

**The Admin was refused at every stage.** Each gate named one role, so an Admin got 403 at HR
approve, HR return, HR edit, Marketing send, Marketing return, the photo upload, IT print, filing a
request and submitting one. The Admin now stands in for any stage, so a request is never stuck
because the person whose turn it is is away:

- `state-machine.ts` gives the Admin every move the table grants anyone at that status, computed
  rather than listed, so a move added for a role is covered without a second edit. It does not
  invent moves nobody has: the Admin still cannot jump from PENDING_HR to PRINTED.
- `canEditFields` returns true for the Admin at any status, widening the owner's own rule of
  23 November ("editing card data after submit: Admin only").
- The photo upload picks the kind from the stage for an Admin: the original before submission, the
  retouched one once Marketing has it.
- The Admin files a request for any department, since an Admin has no department of their own, and
  "New request" is back in their menu.
- An Admin's correction is audited as `ADMIN_EDITED`, not `HR_EDITED`, and ignores the `hrMayEdit`
  switch, which governs HR only.

Covered by `test/db/admin-stand-in.test.ts` (four tests: the whole stage walk as Admin, editing at a
stage HR cannot reach with the switch off, filing for another department while a coordinator is
still refused, and the return reason reaching the coordinator and being cleared on resubmit) and by
a new state-machine test. Checked in a browser too: no browser prompt appears anywhere, the return
dialog saves and the note shows, and the thumbnail measures 0.940 against the card's 47/50 = 0.940.

## Every photo is accepted, and Send no longer waits for a retouch (24 Nov 2026)

The owner could not upload a photo as Marketing, and the Send button did nothing. Three separate
rules were turning photos away, and a fourth was disabling the button.

**The 47:50 crop rule.** `normalizeStaffPhoto` was called with `requireCardRatio: true` for a
Marketing upload, so an edited photo had to be cropped to 47:50 within 2% before it would be
accepted. That is why nothing could be uploaded at that stage. Removed: the card crops the photo
itself, with `preserveAspectRatio="xMidYMin slice"`, exactly as the generator page does.

**The minimum resolution.** Anything under 556 x 591 was refused as `PHOTO_RESOLUTION_LOW`. That is
300 DPI for the printed area and it is still the right target, but it is advice now, not a rule. The
stored photo carries `belowPrintSize`, and the interface says a small photo may print soft instead
of refusing it.

**The file name.** A photo was refused unless its extension and the type the browser declared agreed
with its actual contents, so a PNG saved as `.jpg` was turned away. Both of those are trivially
wrong on an ordinary photo and neither proves anything, so both are ignored. WebP is accepted too.

**The Send button.** `POST /requests/:id/marketing/send` refused with `EDITED_PHOTO_REQUIRED` until a
retouched photo was in, and the button was `disabled` until then, which is why it appeared dead. Both
are gone: when Marketing has nothing to change, the coordinator's own photo goes through.

Also raised `MAX_UPLOAD_BYTES` from 8 MB to 25 MB, since an ordinary phone photo exceeds 8 MB.

**What is still refused, and why.** The first bytes of the file must be a real JPEG, PNG or WebP.
This is not about picture quality: without it, any file at all could be uploaded and later served
back from the portal under a photo URL. There is also a ceiling on the file size and on the pixel
count, so one upload cannot exhaust the server's memory. Transparency is flattened to white, because
it would otherwise print black.

Verified end to end: a 400 x 300 PNG named `photo.txt`, sent with no useful content type, uploads and
the card fills its photo box with it, cropped from the top and not stretched. Marketing's Send then
works with no retouched photo at all, and IT receives a card with a photo on it.

## Returns name their destination, and a returned request is not stuck (24 November 2026)

Three changes the owner asked for after running the portal: a Return should say who it goes back to,
a returned request should be correctable and sendable again, and HR should see both sides of the card.

**A Return names a stage.** The portal has one `RETURNED` status, and it means "with the
coordinator". HR and Marketing each have their own waiting status, so sending a request back to one
of them is the same move as a request arriving there, with the same notification. The Return dialog
now offers the stages the state machine actually allows from where the request is: Marketing chooses
between the coordinator and HR, and HR, which has only the coordinator behind it, sees a sentence
saying so rather than a question with one answer. `returnTo` is optional on the action schema, so a
Return sent without it still goes to the coordinator exactly as before.

**A move that goes nowhere is refused.** `transition()` treats a change whose target equals the
current status as a field edit, which is right for an edit and wrong for an action: a Return aimed at
the stage the request is already at would have passed as a silent no-op. Stage actions now set
`mustMove`, and such a Return is refused with `INVALID_TRANSITION`, the same 409 as any other move
the workflow does not have.

**The note follows the request, not only the coordinator.** `returnReason` used to be shown only on a
`RETURNED` row, so a request sent back to HR carried its note in the database and the email but
nowhere a person could see. The note is now shown wherever the request is waiting, and it is still
cleared the moment the request moves forward, so an old message never lingers on a card that has
been fixed.

**Returned is not a dead end.** `canEditFields` already allowed the coordinator to edit a `RETURNED`
request; the screen did not offer it. "My requests" now gives Edit, Replace photo and Send again on
a request that is with the coordinator, and only on those.

**HR sees both faces.** HR previewed the front only, which was a deliberate narrowing that no longer
matches how HR checks a card. The preview shows front and back, as every other stage does.

Verified: 61 API tests pass, including five new ones in `test/db/return-targets.test.ts`; and in a
browser, Marketing returning to HR with a note, that note appearing on HR's row, the coordinator's
returned request being edited and sent again, and HR's preview showing both sides.

## The portal gets an address of its own (24 November 2026)

The card portal was mounted as a path on the printers portal's host,
`https://printers.kodesportsclub.local/staff-cards`, which collided with the portal already living
there. It now has a name of its own and is served at the root of it:

- `WEB_ORIGIN` and `PUBLIC_BASE_URL` are `https://cards.kodesportsclub.local`.
- `VITE_BASE_PATH` is `/`, in `.env.example`, `apps/web/Dockerfile` and `docker-compose.yml`. The
  front end is built against this, so changing it means rebuilding the web image.
- The nginx container's alias on the Caddy network is `card-portal`, not `staff-cards`.
- `infra/caddy/card-portal.caddy` is a site block for the new name, and replaces
  `infra/caddy/staff-cards.caddy`.

The Caddy network is still `kode-printer_internal`, because that is the Caddy that fronts both
portals; only the site block and the alias are new. The host name is one value: to use a different
one, change it in `.env` and in the site block and nothing else.

`publicBaseUrl` saved in the Admin console wins over `PUBLIC_BASE_URL`, so a portal that has had it
saved needs it updated there too, or the links in its emails keep pointing at the old address.

## Staff IDs are written `ID#` then the number (24 November 2026)

The owner asked for the staff ID to read `ID#` and then the number. The coordinator types the
number on its own; the prefix is put on in one place, `employeeIdSchema` in
`packages/shared/src/card-request.ts`, which both the create and the edit routes use.

Doing it in the schema rather than in the form matters because the ID is unique: if the prefix were
only a piece of text in the form, one person typing `2050` and another typing `ID#2050` would be two
different employees as far as the database is concerned. Now anything typed, with the prefix or
without it, in any of its usual spellings (`ID#`, `id #`, `#`), is stored the one way.

In both forms the prefix sits inside the field as fixed text the person cannot type over, so what
they read is the whole value while they still only type the number. The card prints whatever is
stored, so it shows `ID#2050` with no change to the template.

A staff ID that is nothing but a prefix is refused, and the prefix and number together must still
fit the `VarChar(60)` column, so the number may be up to 57 characters.

Requests created before this keep the ID they were created with; they are rewritten the first time
someone edits them. Converting the existing rows is a one-line database update if the owner wants
it, but nothing in the portal depends on it.

Verified: 67 tests pass, six of them new in `apps/api/test/employee-id.test.ts`; and in a browser,
a request created by typing `3077` alone is stored as `ID#3077`, prints `ID#3077` on the card, and
opens in the edit dialog as the prefix plus `3077`, not a doubled prefix.


## Validation, responses, logging and the module layout (24 November 2026)

The owner asked for numbers-only staff IDs, a cleaner folder structure, one file for error
responses and one for success responses, Pino logging, a show/hide password toggle and clear
error messages on every screen.

### Staff IDs are digits only

The number after `ID#` may contain only the digits 0-9: no letters, spaces, dashes or symbols.
The rule is written once, in `employeeIdSchema` in `packages/shared/src/card-request.ts`, next to the
`ID#` prefix rule. The browser and the API both import that file, so the form and the server cannot
disagree, and a request sent around the form (a script, an old browser tab) is still refused.

The checks run in this order so the most useful message comes first: something was typed, then
digits only (`Staff ID must contain numbers only (0-9).`), then it fits the `VarChar(60)` column.
The Staff ID box on the new-request form drops any character that isn't a digit as it is typed or
pasted, and says why under the box. The edit dialog drops non-digits too.

Requests saved before this rule keep their old ID until someone edits it. The tests that used IDs
like `K-9001` now use digits.

### One error catalogue, one success helper

`apps/api/src/common/responses/error-response.ts` lists every error code the API can send, with its
HTTP status and a default plain-English message. Code throws `new AppError('CODE')` or
`new AppError('CODE', 'a more specific message')`. The status always comes from the catalogue, so
the same problem always gets the same status, and a misspelt code is a compile error. Every error
has the same shape: `success: false`, `error.code`, `error.message`, `error.details` (one
`{ field, message }` per bad field) and `requestId`.

`success-response.ts` gives `sendOk`, `sendCreated` and `sendNoContent`. A success carries
`success: true` and a readable `message` beside the usual payload keys (`item`, `items`, `user`, …).
The keys were kept at the top level rather than moved into a `data` wrapper, so no screen or test
had to change. The `/internal` answers that n8n reads keep their exact old shape.

### Clear errors on the screens

Zod's own messages are written for developers ("Too small: expected string…"). The error handler
keeps any message a schema wrote itself and replaces the rest with plain sentences that name the
field ("First name is required or too short."). The first problem is also the headline.

In the portal, `apps/web/src/lib/api.ts` turns every failed call into one message: the headline,
then a bullet per field. A lost connection, an expired session, a 403, a 409, too many attempts and
a server error each get their own sentence, and a server error adds its reference id. The error
boxes show several lines.

### Show/hide password

`apps/web/src/components/PasswordInput.tsx` is one component used everywhere a password is typed:
the sign-in page, the Admin console's new-account form and the Reset password dialog. The eye
button has `tabIndex={-1}`, so Tab still goes from the password to the next field, and
`aria-pressed`, so a screen reader can tell whether the password is showing.

### Pino logging

The logger is in `apps/api/src/config/logger.ts`. pino-http writes one line per HTTP call, at
`info`, `warn` (4xx) or `error` (5xx), and gives each call a request id. That id is echoed in the
`X-Request-Id` header and in every error body, so a person can quote it and the log lines can be
found. Each module logs its own events through a child logger (`module: "auth"`, `"requests"`, …):
sign-ins, failed passwords, stage changes, uploads and admin changes. Cookies, CSRF tokens, the
internal key and passwords are redacted. Health checks are not logged. `LOG_PRETTY=true` gives
coloured lines in development (pino-pretty, a dev dependency). Leave it off in Docker, so the logs
stay one JSON object per line.

### Module layout

Each feature in `apps/api/src/modules` (auth, requests, admin, internal, health) is split the same
way:

- `*.routes.ts`: which URL calls which handler, and which middleware guards it
- `*.controller.ts`: reads the request, validates it, calls the service, sends the response
- `*.validation.ts`: the Zod schemas for what the client may send
- `*.service.ts`: the business rules, with no Express objects in them
- `*.repository.ts`: the Prisma queries, with no business rules in them

Two files sit outside that pattern on purpose. `requests.workflow.ts` holds `transition()`, which
must read and write through one transaction, so it uses the transaction client directly rather
than the repository. `state-machine.ts` stays a pure function, so its unit tests need no database.

`apps/api/src/common` holds what every module uses: `errors/app-error.ts`, the two response files,
the middleware (auth and CSRF, the error handler, the rate limiters, the request logger) and
`utils/storage.ts`. Code used by more than one module therefore has one home, and modules do not
import each other's internals. That keeps a module's own folder readable on its own.

Verified: 26 unit tests and 48 database tests pass after the restructure. Five of the database
tests are new, in `apps/api/test/db/responses.test.ts`, and cover the error and success envelope.

## Sign-in limits: per account, with a higher cap per address (25 Nov 2026)

The portal used to allow 10 sign-in attempts per 15 minutes, counted against the address and the
account together (`ip|email`). Two things were wrong with that.

First, the limit was too easy to walk around. Because the address was part of the key, a guesser
who moved to a phone, another office or a VPN started again from zero against the same account.
The account itself, which is what is actually under attack, had no limit of its own.

Second, the limit was too easy to trip by accident. A whole office shares one public address, so
one person typing their password wrong a few times ate into an allowance everyone else shared.

So the one limiter is now two, in `apps/api/src/common/middleware/rate-limit.middleware.ts`, and
a sign-in must pass both:

- **Per account**, keyed by the email being tried: 5 failures per 5 minutes
  (`RATE_LIMIT_LOGIN_PER_ACCOUNT`). This is the anti-guessing limit, and it follows the account
  wherever the attempts come from.
- **Per address**, keyed by the caller's address: 50 failures per 5 minutes
  (`RATE_LIMIT_LOGIN_PER_IP`). Deliberately ten times higher. It is only a safety net against a
  flood from one machine, so an office of twenty people is never shut out by one of them.

Both skip successful sign-ins, so only failures count. Signing in, working, signing out and
signing back in never uses up the allowance; wrong passwords do. That is what makes the tight
per-account number of 5 safe to set.

The block is now 5 minutes rather than 15, in both places that hold somebody back: the limiters'
window (`RATE_LIMIT_LOGIN_WINDOW_MINUTES`) and the database lock after five wrong passwords
(`ACCOUNT_LOCK_MINUTES`). 15 minutes was chosen for safety and proved to be mostly a punishment
for the staff who mistype their own password: it is long enough to generate a phone call to the
Admin. 5 minutes is short enough to wait out and still slow enough to make guessing hopeless: at
5 attempts per 5 minutes, 1,000 guesses would take over 16 hours, and the account lock stops it
long before that.

The two defences stay separate on purpose. The limiters live in memory and are fast but reset when
the API restarts; the account lock lives in the database and survives a restart. Neither depends
on the other.

Verified: `apps/api/test/db-limits/rate-limit.test.ts` now checks that twelve wrong passwords on
one account are throttled, that another person on the same address can still sign in while that
is happening, and that repeated successful sign-ins are never throttled.

## Arabic and English, IT editing, a working Contact support, and the club's branding (25 Nov 2026)

Four things the owner asked for in one batch. They are listed separately because they are separate
decisions, even though they were built together.

### IT may correct a card before it is printed

Until now a wrong name or staff number on a card that had already reached the print queue had to go
back to the Admin. IT, the people actually holding the card stock, could see the mistake and not
fix it.

`canEdit()` in `apps/api/src/modules/requests/state-machine.ts` now answers yes for IT while the
request is `READY_TO_PRINT`, in the same way it already answered yes for HR while the request is
`PENDING_HR`. The service function is `itEdit()` in `requests.service.ts`, written to mirror
`hrEdit()` rather than to share code with it, because the two stages check different statuses and
write different history.

Like HR editing, it sits behind an Admin switch: `itMayEdit` in the portal settings, read in
`apps/api/src/modules/admin/settings.service.ts`. The switch reads "on unless explicitly turned
off" (`saved['itMayEdit'] !== false`), so a portal whose settings were saved before this switch
existed keeps working and IT editing is on by default. Turning it off answers with
`IT_EDIT_DISABLED` (403).

Every correction is still written to the request's history, with the action `IT_EDITED` (or
`ADMIN_EDITED` when an Admin does it from the same screen). `RequestEvent.action` is a String in
the Prisma schema, not an enum, so no migration was needed for the new value.

The screen is the print queue itself (`LivePrintQueue` in `apps/web/src/pages/RequestQueues.tsx`),
which gained an Edit button and reuses the existing `RequestEditDialog`. The panel used to say
"Card data is corrected by the Admin, not by IT"; it now says the mistake can be fixed there.

### Contact support sends a real email

"Contact support" was a button that did nothing. It now opens a dialog that writes the message for
the person and hands it to their own mail program.

A new read-only endpoint, `GET /api/support/contact` (`apps/api/src/modules/support/`), answers
with the address support should go to: the IT stage address from the Admin settings, falling back
to the Admin address, and saying plainly that no address is set when neither is filled in. No
address is ever hard-coded in the web app, and the endpoint needs a signed-in session.

The dialog (`apps/web/src/components/SupportDialog.tsx`) then opens a `mailto:` link with the
subject and a body already carrying who is reporting, their role, the screen they were on, the URL
and the time, so IT does not have to ask. There is also a Copy address button for anyone whose
machine has no mail program set up.

It deliberately does **not** send the email through the portal. A portal-sent message would depend
on the shared mailbox and on n8n being up, which is exactly what may be broken when somebody needs
support. A `mailto:` link works even when the portal's own outbox does not, and it leaves a copy in
the reporter's Sent folder.

### Arabic and English, with the card left alone

The portal's screens now switch between English and Arabic, and the whole layout mirrors for
Arabic. The owner asked for the frontend only: the printed card keeps its existing English layout
and is not touched.

The translation layer is `apps/web/src/lib/i18n.tsx`. It is a dictionary keyed by the English
sentence, so the code still reads as English (`t('Ready to print')`) and nothing breaks when a
translation is missing: an unknown line falls back to the English text. The choice is remembered in
`localStorage` under `kode-language` and sets `lang` and `dir` on the page itself, so the browser
mirrors the layout, hyphenates and reads the page aloud correctly without any extra work. Numbers
and dates go through `Intl` (`ar-EG` or `en-GB`), so Arabic shows ٢٥ نوفمبر ٢٠٢٦ and English shows
25 Nov 2026.

`dir="rtl"` mirrors most of a layout for free. What it cannot mirror is anything pinned with `left`
or `right`, anything pushed with `margin-left: auto`, and an arrow that points one way. Those, and
only those, are listed in `apps/web/src/rtl.css`, which also forces staff IDs, email addresses and
URLs to stay left-to-right inside Arabic sentences. The language switch is in the top bar of every
screen, on the sign-in card, and in Settings.

No translation library was added. A dictionary and one function cover a portal this size, and
adding a library would have meant a new dependency, a build step and message files for a few
hundred lines of text.

### Branding, and the elements that did nothing

The title is now "Card Portal" with "Kode Club" in the box underneath it, and the club's logo
(`apps/web/src/assets/kode-logo.png`) is on the sign-in card and in the header of every screen. The
logo is the portal's, not the card's: the printed card is unchanged.

Two things that looked interactive and were not have been removed: the notification bell, which
carried a permanent unread dot that never cleared and opened nothing, and the workspace switcher,
which looked like a dropdown with nothing to switch to. The workspace box is still there, now as
plain text naming the club.

### Also fixed here

A photo whose file is missing from storage answered 500. The row in the database was fine and the
file behind it was gone, which is a 404 for whoever asked for it. `downloadPhoto` in
`requests.controller.ts` now recognises `ENOENT` and answers `PHOTO_NOT_FOUND` with a message
saying the file is missing from storage, so a missing photo no longer looks like a crashed server.

Verified by running it: 26 unit tests, 47 database tests and 2 rate-limit tests pass; both apps
typecheck clean; and the built web app was driven in a browser in Arabic and in English, signing
in, moving through the dashboard and opening the print queue and the support dialog.

## The staff number is exactly four digits (25 Nov 2026)

The staff number was "digits only, any length". The owner's rule is four digits, no more and no
fewer, written after the `ID#` prefix: `ID#2050`.

`packages/shared/src/card-request.ts` keeps both rules rather than replacing one with the other,
because they are used at different moments:

- `STAFF_NUMBER_PATTERN` (`/^\d+$/`) is "digits only". The form checks it on every keystroke, while
  the number is still half-typed, and drops anything that is not a digit as it is typed or pasted.
- `STAFF_NUMBER_EXACT_PATTERN` (`/^\d{4}$/`) is the real rule, checked when the request is sent.
  A half-typed number is not an error, so complaining about its length while somebody is still
  typing would be wrong.

Both live in one `superRefine` rather than two `.refine` calls, because Zod runs every refinement
and would otherwise put two sentences on the same field: "K-7001" would be told both that it has
letters in it and that it is not four digits, which is one complaint too many. The digits check
runs first and stops there when it fails.

Both boxes that take a staff number (the new request form and the edit dialog) now stop at four
digits, so "too long" cannot be typed at all. "Too short" is caught on submit, with the message
"Staff ID must be exactly 4 digits."

The database column is unchanged (`VarChar(60)`) and no migration is needed. **Staff IDs already
stored are not re-checked**, so any existing request whose number is not four digits keeps its
number until somebody edits it, and will be refused at that point.

Verified: `apps/api/test/employee-id.test.ts` checks that 1, 2, 3, 5 and 57 digits are all refused
with the length message and that four digits pass; 26 unit tests, 47 database tests and 2
rate-limit tests pass.

## Marketing's step is done by the portal now (26 Nov 2026)

Marketing used to stand between HR and IT: they cut the person out of the submitted photo, put
them on the club's grey, cropped and lit it, and pressed Send. The owner asked for that role to go
away, with one rule in their own words: **a photo HR approves must be turned into the finished
version; a photo HR rejects must never be touched.**

So HR's Approve no longer hands the card to a person. It moves the request to `CARD_BUILDING`,
where the worker prepares the photo, and from there the card goes straight into IT's print queue.
A coordinator typically sees it as one step: approved, then ready to print a second or two later.

### Where the work happens

`services/photo-prep/` is a small Python service of two files, in its own container.

It is separate from the API for two reasons. The tools that do this well are Python (U2-Net
through `rembg`, OpenCV, Pillow), and the model is about 170 MB, which has no business inside the
API image. Keeping it apart also means a photo that crashes the cut-out cannot take the portal
down with it.

Nothing is paid for and nothing leaves the machine. U2-Net is MIT-licensed and is baked into the
image when it is built, so the running container needs no internet at all. **The first
`docker compose build photo-prep` downloads the model and takes a few minutes; after that the
image is cached.**

Two endpoints, both POST with the image bytes as the body:

- `/check` says whether a card can be printed from this photo, and changes nothing. The portal
  calls it while the coordinator is still on the upload screen.
- `/prepare` does the work and returns the JPEG. The portal calls it only after HR has approved,
  which is the owner's rule, enforced by the state machine rather than by a flag: the only way
  into `CARD_BUILDING` is HR's Approve.

### Why the numbers in `app.py` are constants and not settings

`OUT_W/OUT_H` 960 × 1280, `BG` (181,181,181), `HEAD_TOP` 0.096, `HEAD_WIDTH` 0.475 and
`FACE_LUMA` 140.3 were each measured from the finished example the owner supplied on 25 November
2026. They are the look of every card the club prints. A setting invites somebody to change one
and quietly make this year's cards not match last year's, so they are constants, with the
measurement written beside them.

Brightness is corrected with a gamma on the **lightness channel in LAB**, never on red, green and
blue separately. The first attempt did lift the three channels together and washed the colour out
of an orange shirt; it also would have shifted a darker or lighter complexion rather than simply
exposing it the same. The gamma is applied twice: the arithmetic lands close, and a second small
pass closes the remaining gap, because a gamma on LAB lightness is not the same curve as the plain
luma the target was measured in. On the owner's own example that is the difference between a face
at 135 and one at 138, against their target of 140.

### No migration, deliberately

`CARD_BUILDING` and `BUILD_FAILED` were already in the database enum from the old build step,
which was retired on 24 November. They are reused here with new meanings — "the photo is being
prepared" and "it could not be prepared, HR please look" — so this whole change needs no migration
and no downtime. The prepared photo is stored as a `PhotoAsset` of kind `EDITED`, which is the
same kind Marketing's retouched photo used, so everything that already reads "the photo the card
is built from" needs no change either.

### What happens when it goes wrong

| What went wrong | What the portal does |
| --- | --- |
| The photo service is down or too slow | The request stays in `CARD_BUILDING` and is tried again after 5s, 15s, 1m, 5m, 15m. Only after six tries does it fail. |
| The photo cannot be used (nobody in it, two people, the cut-out failed) | `BUILD_FAILED` straight away, with the service's own sentence on the request. Trying again would fail the same way. |
| The photo service is down at upload time | The photo is stored anyway and nothing is refused. Refusing uploads because a background service is restarting would stop the portal doing its actual job, and the photo is checked again when it is prepared, where a failure is recoverable. |

`BUILD_FAILED` lands in **HR's own queue**, with the reason on the request, and HR either asks for
another try or sends the request back for a new photo. **It sends no email on purpose**: that
would mean a new branch in the n8n workflow and a new template to write, for a state HR is already
looking at. `CARD_BUILDING` sends none either — it lasts a second or two.

### The checks at upload, and the switch that turns them off

A photo is refused at upload only for things no card can be printed from: no face, more than one
person, the person too far away, the head cut off at the edge, too blurry, or too few pixels to
print. A possible cap or hood, and a photo that will look soft in print, are **warnings shown to
the coordinator and recorded on the upload's audit event** — they are not refusals, because a tall
hairstyle looks exactly like a cap to a computer and because the owner's own acceptable example is
below print size.

The thresholds were tuned against three real photos, which is not many. `PHOTO_PREP_BLOCK_BAD_UPLOADS=false`
in `.env` keeps the warnings but stops the refusal, so if the checks ever turn away a photo that is
fine, the portal can be put back to how it worked before without a code change.

### Marketing is not deleted

The role, its screen and its moves are all still there, and `PENDING_MARKETING` is still a status
a request can sit in. Nothing new ever arrives there: HR cannot send a request to Marketing any
more. It is kept so that **any request that was already in Marketing's queue when this went live
can be finished** rather than being stranded — either the old way, or by sending it into the new
photo step. Once that queue is empty it stays empty, and the role can be retired by hand.

### IT can send a card back

With Marketing gone there is nobody between HR and the printer, so IT is the last person to see
the card. `POST /:id/it/return` lets IT send one back to the coordinator (for a bad photo) or to
HR (for wrong details), with a reason, instead of printing a card that will be thrown away.

Verified by running it: the service was started and the owner's own before/after pair put through
it — the output is 960 × 1280 on grey (181,181,181), head width 0.478 of the frame against the
target's 0.478, head top 0.091 against 0.095, face brightness 138 against 140. 42 unit tests and
the database suite pass, and the API, worker and web app all typecheck clean.

## Marketing is out of the process completely; full-size photos (26 Nov 2026, later)

The owner's instruction: remove Marketing from the process completely. Once HR clicks Approve, the
photo-editing step runs, and nothing else stands between HR and IT. Two further instructions came
with it: full-size photos must come out clear and sharp, and the goal is an accurate card rather
than a refused photo.

### What "completely" means here

- **No screen, route, queue or move for Marketing.** The Photo workbench page, `POST
  /:id/marketing/send` and `/marketing/return`, Marketing's upload of an EDITED photo and the
  `MARKETING` return target are all deleted. A person can no longer upload the card photo at all:
  `POST /:id/photo` is the coordinator's (or the Admin's) ORIGINAL only.
- **Marketing is no longer a stage in settings.** The Marketing recipient address, `MAIL_TO_MARKETING`
  and the "Waiting for Marketing" dashboard row are gone. The dashboard shows "Photo being prepared"
  and "Photo needs attention (HR)" in its place, because a request that is stuck in the photo step
  must be visible to the Admin.
- **The role cannot be given any more** (the Admin console no longer offers it). The database keeps
  `Role.MARKETING` and `RequestStatus.PENDING_MARKETING` in their enums, because dropping a
  PostgreSQL enum value needs a migration and history rows still carry both. They are retired, not
  removed: no code moves anyone into them.
- **An account that still has the role must see nothing.** This is the one place the change could
  have leaked data: the queue query used to end in `: {}`, which means "everything", and the
  Marketing branch was the thing in front of it. It now ends in "only the Admin sees everything,
  any other role sees nothing", and a test signs in as a Marketing account and checks it gets an
  empty queue, a 403 on upload and on reading someone else's request, and a 404 on the old routes.
- **Requests already in Marketing's queue are not stranded.** HR approved them, so the worker moves
  each one into CARD_BUILDING (`MARKETING_STEP_AUTOMATED` in the audit trail) at the start of its next
  round, and they go through the same automatic step. Only the portal (the SYSTEM role) has that
  move; no person does.
- **The n8n workflows were not changed.** They are installed in the owner's own n8n, so editing the
  JSON here would not change what runs there. The portal no longer emits `request.hr_approved`
  (it was Marketing's email), so that branch of WF1 is simply never reached, and WF2's reminder
  query no longer returns Marketing's stage. Nothing needs re-importing.
- **No emergency "send it on by hand" route.** The old Marketing send route doubled as the Admin's
  way out if the worker died holding a request. It is gone on purpose: a request left in
  CARD_BUILDING is picked up when the worker restarts (compose restarts it), and a photo service
  that stays broken ends in BUILD_FAILED after six tries, which HR sees.

### Full-size photos

A photo is now handled in four stages, and each is chosen so that a bigger photo is better, not
slower or more likely to be refused.

1. **Looked at on the whole file, judged at a fixed size.** Faces and blur are measured on a copy
   scaled so its longest side is 1280 px, which is the size the thresholds were tuned on. Before
   this, a sharp 12-megapixel photo read as *blurrier* than a sharp phone-chat copy (the same
   picture has less fine detail per pixel the more pixels it has), so the best photos were the most
   likely to be refused for blur. The number of pixels in the head, which is what decides print
   quality, is measured on the **original** file's pixels instead.
2. **Cropped to what can reach the card.** The card shows about two head-widths across and two and a
   half down from the crown, so the original is cropped to a little more than that around the
   detected head before anything slow happens. That is what makes a half- or full-length photo work
   (the old method read the head width from the top quarter of the *person*, which for a full-length
   photo includes the shoulders) and what keeps a small head in a big photo sharp. The crop makes
   the person the same height in the working copy as in the owner's own finished example, so the
   head width is measured exactly the way the target was.
3. **Cut out on a working copy of at most 2.5 megapixels.** Alpha matting memory grows with pixel
   count; at 2.5 MP a typical close portrait still has a head wider than the 456 px the card shows,
   so nothing visible is thrown away. A 28 MP test file takes under 3 seconds to prepare.
4. **Sharpened for the direction it moved.** Enlarging gets the existing unsharp mask. Reducing a
   bigger-than-needed photo to the card gets a gentler one, because every camera file is slightly
   flat at pixel level and shrinking keeps that flatness. It is off when the photo was barely reduced.

### Refusing less

A photo is now refused only when the card would come out *wrong*: nobody can be picked out, more
than one person, the top of the head is cut off, fewer than 120 pixels across the head in the
original, or too blurry to rescue (Laplacian variance under 15; it used to be 40). Everything else
is a warning for HR: a little soft, enlarged, head close to the side, a possible cap, and a face the
detector could not find.

That last one used to be a refusal ("no face"), and it was the most likely wrong refusal, because the
face detector is old and misses a head turned a little or lit hard from the side. Now, when it finds
no face, the service reads where a face would be from the cut-out's proportions so the brightness can
still be set; forcing the detector to find nothing on the owner's orange photo gives a card within
0.5 brightness of the normal one.

EXIF rotation is applied inside the service as well as on upload, and the service's upload ceiling
is 64 MB (it was 25 MB, and the portal re-encodes a 25 MB upload at quality 95, which can be larger).

### What was and was not verified

Run: the owner's three photos through the real service (all pass `/check`; the orange card matches
the target at head width 0.477 against 0.474, head top 0.094 against 0.0945, face brightness 137.8
against 140.3, background exactly 181,181,181); a 28-megapixel file; an EXIF-rotated file; and the
no-face path. The unit and database suites pass (35 and 51), including new tests for the retired
Marketing account and for the old queue being adopted.

**Not verified: sharpness on a real full-size original.** The owner's examples are 720-960 px wide
chat copies, and a large test file made by enlarging one adds no detail, so how much crisper a
genuine camera original comes out has not been seen. The path is built so it should be at least as
sharp as the enlarged cases; it needs the owner's own originals to confirm.

### The photo-prep container did not start (26 Nov 2026, found by the owner)

The container exited at start with `RuntimeError: cannot cache function '_make_tree': no locator
available`. The alpha-matting library compiles its functions with numba and caches them on disk;
numba looks next to the library, then in the user's home folder. The service runs as the unprivileged
user `prep` (no home folder, and the library's folder is root's), so it had nowhere to write.

It passed the build because the build's "import the service" check ran as root, which can write
anywhere. Two changes: `NUMBA_CACHE_DIR=/numba-cache`, a folder created and owned by `prep`; and the
import check now runs *after* `USER prep`, so it exercises the same permissions the running container
has and also warms the cache. Reproduced first (a user with no home folder gets exactly that error),
then confirmed fixed: as that user the service imports, answers `/health`, and prepares a photo over
HTTP. Not run: the Docker build itself, since there is no Docker in the container this was worked in.

### The edited photo looked flat and pale next to the owner's example (26 Nov 2026)

The owner sent the portal's output next to their finished example: same face brightness, but the
portal's card was milky, the hair grey and the colour weak. Measured on the same person, the
example against the portal (LAB lightness / chroma): hair 17 against 48, face colour 34 against 27,
shirt colour 82 against 66, darkest 1 % of the person 10 against 18. The cause was the tone step: one
plain gamma (about 0.56) on lightness to get the face to the standard, which lifted everything with
it, and nothing to put the colour back.

The measured difference from the original photo was not one number: face +20 lighter, shirt +7,
hair 10 darker. The face was dark because the person stood in front of a bright wall, and that is a
local problem; a global curve strong enough for the face blows out the shirt. So the tone step is now:

- a gamma on the whole person that keeps the photo's own black and goes no brighter than 0.82;
- whatever the face still needs, added on the face and neck alone through a soft elliptical mask,
  with the black released inside it (holding it down there left a blotchy stencil on the beard);
- brightening that is eased in above the black over 0.25 of lightness instead of switched on at it,
  after a first try with a hard edge posterised the face;
- shadows pressed down outside the face, so hair and dark clothes stay dark;
- a vibrance boost on colour, 1.15x to 1.7x, larger for muted colours.

Result on the owner's photo, against their example: face lightness 58 / colour 31 (59 / 34), shirt
lightness 67 / colour 80 (65 / 82), median lightness 65.1 (64.7). Hair is still lighter than theirs
(26 against 17) and its strands are coarser.

**Tried and dropped:** enlarging a small head before the cut-out so the edge is finer. The matting
left a bright rim around the hair, which is worse than the blockiness it was meant to cure.

**Not fixable here:** the owner's example has detailed curls because it was made from a better
source than this 720 x 1280 photo, where the head is 190 pixels across. The service cannot add
detail the camera never captured; a sharper original gives a visibly better card.

### The photo is inspected, and only what it needs is done (26 Nov 2026, owner's question)

The owner asked whether the pipeline can look at a photo and decide what to do, so that a close
framing is not cropped to a face and a photo that is already well lit is not brightened. Framing
already worked that way: the head is measured and scaled to the card's head size, never cropped to a
face. Lighting did not: every photo was lifted to the same face brightness, and the colour and shadow
work was always at full strength. The owner's own close-up (a darker complexion in a grey studio, face
94 against the standard 140) was lifted by half again.

A face's brightness alone cannot tell a dark complexion in good light from a pale one in a dark
photo, so the need is judged against what is behind the person (`lift_need` in `app.py`): the owner's
backlit orange photo has a face at 0.44 of its wall, their finished example 0.78. The lift is the
share of the way to the standard that this ratio asks for, colour and shadow work scale with it (down
to 35 %), and a face already near the standard is left alone. Results: orange 0.99 (full), close-up
hoodie 0.64, cap photo 0.11, the finished example 0.01 and its output is the same picture (mean
difference 5.7 of 255, edge and JPEG noise).

Also fixed in passing: for a photo cut off at the chest, the body was carried down the frame from the
last 14 rows, so a line of print on the hoodie became a pale block. It now uses one colour per column
from the last 40 rows, the median, which ignores the print.

**Limit:** this is a rule on one measurement and was tuned on four photos. A dark-skinned person in a
dark room against a dark wall would read as lit. The warning to HR and their eyes on the preview are
still the check.

### A snapshot in a busy room is refused (26 Nov 2026, owner's instruction)

The owner sent a selfie taken in an office (ceiling beams, glass doors, furniture behind, face close
to the lens, glasses with reflections) and said a coordinator sending that should be rejected. The
service had accepted it with one warning and made a card from it. The thing that most clearly
separates it from the photos that are fine is the background, so `inspect` now measures it:
`background_clutter` is the share of background pixels that are edges (Canny), leaving out a band
around the person. Measured: the owner's orange-shirt photo (white wall, pillar, door frame) 0.0065,
the finished example and the studio photos 0.0, the office selfie 0.047, and the earlier cap photo
0.035. The limit `MAX_BACKGROUND_CLUTTER` is 0.02. Over it the upload is refused ("take it again in
front of a plain wall"); `PHOTO_PREP_BLOCK_BAD_UPLOADS=false` still turns refusals into warnings.

This also refuses the cap photo, which was accepted before: it was the same kind of room. Chosen with
six photos, so expect to tune it; a plain wall with a poster or a window right behind the person
could be refused wrongly. Not detected, and still only for HR's eyes: glasses glare, camera held low
or high, head tilted.

### More of the body for tall heads (26 Nov 2026, owner's request)

The owner looked at the black t-shirt photo's card and said it was focused on the head more than usual
and should show more of the body: "75 % instead of 60 %". The cause was that the head was sized by its
width only (0.475 of the frame), and this person's head is tall (hair volume, long face): crown to
chin was 0.53 of the frame's height, against 0.49 in the owner's finished example, so only 37 % of the
frame was left under the chin.

The head is now also held to `MAX_HEAD_HEIGHT` = 0.44 of the frame's height, and whichever limit gives
the smaller head wins. That is about 17 % smaller for this photo, which is what 60 % to 75 % asks for.
Measured crown-to-chin before the cap: finished example 0.49, orange-shirt photo 0.46, hoodie close-up
0.435, t-shirt 0.53. So the hoodie is untouched, the orange photo is 4 % smaller, the t-shirt 17 %.

**Consequence:** the finished example itself, put through the service, would now come back 10 % smaller
than it is (its head is 0.49). It is a reference and is never processed, but it means cards made from
photos like it are slightly smaller-headed than the reference. Set `MAX_HEAD_HEIGHT` to 0.49 to
restore the reference size exactly (and the t-shirt then shows only 8 % more).

### A face with no shoulders is refused (28 Nov 2026, owner's question)

The owner asked what happens when HR sends a photo that is just a face filling the frame. Tested by
cropping the t-shirt photo to a face. Two cases: if the crown touches the top edge it was already
refused ("top of the head is cut off"). If the whole head is in but the photo ends at the chin, it
was accepted with a warning and the card came out with the neck smeared down the frame as a
stripe, because the service carries the last rows of the body down to the bottom edge and here those
rows were skin.

It now measures the person below the chin, in head-widths (`bodyBelowChin`), and refuses under
`MIN_BODY_BELOW_CHIN` = 0.35 with "the shoulders are not in that photo, only the face". The test
face-filling crop measured 0.10; every real photo tried measured 1.0 to 1.5 (the chest-cropped
t-shirt photo 1.25). The service never crops or zooms to "fix" a face-only photo: it cannot invent
shoulders, so it asks for another photo.

### Haze removal, and small heads handled by tier (28 Nov 2026, owner's request)

The owner asked not to refuse small heads, but to give each head-size range its own handling so a
small head does not come out hazy and washed out like the orange-shirt photo.

**The haze was not a size problem and the tiers could not fix it.** Measured on the person's pixels in
the unedited photos (LAB lightness, 0-100): the orange photo's darkest 1 % is 19.6, against 2 for the
black-clothes photos and 10 in the owner's finished example. That photo was taken into a bright white
wall: a veil of light, not a lack of pixels. So `dehaze` measures the person's darkest 1 %, takes
whatever it sits above 10 off the bottom (never more than 14) and stretches the scale back. On the
owner's orange photo, against their example: face 59.3 lightness / 32 colour (59 / 34), hair 15 (17),
shirt 63 / 80 (65 / 82), darkest 5 % at 16 (21). Photos with true blacks measure under 3 and are not
touched; the earlier 1-2 point differences from the example are in noise.

**Size tiers (what the pixels allow):** sharpening is chosen by the enlargement (card head width 456
divided by the head width in the original). Four tiers, in `finish_tier`: reduced, native, enlarged,
small (table in the README). To test them, two full-size studio photos were shrunk to heads of 90, 150
and 220 pixels and each card was compared with the card made from the full-size file: the stronger
sharpen for the small tier raises edge sharpness (0.27 to 0.39 of the full-size card's at a 150-pixel
head) without moving the card away from it (SSIM 0.965 to 0.962). Stronger again, and a local-contrast
step, were tried and made the card less like the full-size one (halos at the hair, SSIM down to 0.93).

**What no tier can do:** at a 90-pixel head the card is about a fifth as sharp as one made from the
full-size file (0.07-0.22), at 150 about a third. A small head cannot be made to look like a large one
without redrawing the face, which was not done. The floor stays at 120 pixels (`MIN_HEAD_PIXELS`), and
under 253 pixels HR gets the actual pixel count in the warning.

### The orange card came out dark and rough in the face (28 Nov 2026, owner's comparison)

The owner put the new orange card between the old one and their example and said it was not close: the
face was harsh and dirty-looking, eyes too dark, shadow under the jaw. The numbers matched the example
(face 59 / 32) but the picture did not, because the haze step had darkened the face along with the rest,
the lighting step then had to brighten it back at the limit of its range (gamma 0.48), and that
amplified stubble and shadow into rough skin. Two changes:

- The haze removal spares the face (85 % less taken off inside the face mask) and the shadow
  deepening spares it more (90 %). The face gamma on the orange photo is now 0.64, not 0.48.
- The head-height cap was too hard: it made a normal head 4 % smaller and would have made the
  owner's finished example 10 % smaller. It is now free up to 0.49 of the frame height and shrinks the
  head only above that (`allowed = 0.49 - 1.2 * (height - 0.49)`), tuned so the black t-shirt photo, which
  the owner approved, is unchanged (scale 1.151, was 1.145).

Against the example (28 Nov): face 57 / 31 (59 / 34), jaw 53 / 26 (52 / 28), hair 18 (17), shirt 65 / 80
(65 / 82), darkest 1 % 8 (10). Regression against the version sent earlier that day: hoodie 1.25 and
t-shirt 2.3 of 255 mean difference, the finished example now comes back at its own size (it was 16.3
different before).

### Face colour: yellow-green instead of the example's warm pink (28 Nov 2026, owner)

The owner said the face was still poor in colour next to their example. Measured on the cheek patch
(LAB, hue in degrees from red-green toward yellow-blue): the example is lightness 58.9, colour 34.2, hue
49.1; the card was 57.4, 30.7, 53.3 (yellower, and a redness of 18 against 22). The source photo is
lit by a warm white wall, and the lift keeps that cast. So, for the face only and only on photos that
had to have the face lifted: turn the hue toward red (by at most 8 degrees, only when it is yellower than
52), give back colour (up to chroma 37, at most 25 % scaled by how much lift was needed), and hold very
colourful skin back above 36 so the forehead is not orange. Pixels are weighted by how skin-like they are
(colour under 48), because the face ellipse also takes in the collar of an orange shirt.

Two things went wrong on the way and are recorded so they are not repeated: lengthening the face
ellipse upward to brighten the forehead pulled the hair and the collar into it, the hair went grey (L 46
against 17) and the shirt went pale; reverted. And the skin step first ran on every pixel in the ellipse,
which washed the shirt; it is now limited to skin-coloured pixels.

Result on the orange photo against the example: face 57.4 / 33.2 / hue 49.7 (58.9 / 34.2 / 49.1), shirt
65 / 80 (65 / 82), hair 18 (17). Not matched: the forehead highlight (71 against 77) and the jaw, which is
less pink in the example. Regression against the version of earlier today: black hoodie 0.5 of 255 mean
difference, black t-shirt 0.2, finished example 0.0. What remains different is detail: the example has
sharp curls and skin texture; this photo's head is 190 pixels wide.

### Speckled, pale fringe round the hair of the orange photo (28 Nov 2026, owner's marked-up image)

The owner circled the hair edge on the orange card: overlapping, messed-up colours, a white patch at the
left. Looking at the cut-out at 4x: the matte is a thick soft blob with no strands, and the colour of its
edge pixels is a mix of hair and the white wall behind; over the card's grey that shows as a pale,
blocky fringe, and the wall had shown through a curl at the left as a bright spot.

Two steps in `clean_edge`: (1) edge pixels lighter than the person's own colour just inside the edge
are given that colour (inpainted from inside, the matte's transparency kept); (2) for small-tier photos the
matte is also smoothed and its faint outer part cut (70 to 215 of 255). The first run on every photo
changed hair detail on clean studio photos (strands smoothed to a helmet; checked on the finished example,
the hoodie and the t-shirt, and on those two shrunk to small heads), so it is limited: step 1 runs only
when the old wall was lighter than the card's grey (luma above 193), which is when a fringe is visible at
all, and step 2 only for the small tier. A grey studio wall is darker than the card, so it never runs.

Regression against the version sent just before: hoodie, t-shirt, t-shirt chest crop and the finished
example 0.00 of 255 (identical); the hoodie and t-shirt shrunk to small heads 0.00; the orange photo
0.49 (the fringe and the white patch). Not checked: a high-resolution photo in front of a white wall (none
available); there only step 1 runs.

### Grey streaks of hair beside the face (28 Nov 2026, owner's circle on the orange card)

The owner circled the temples and eyes area on the orange card against their example: the hair beside
the face was a grey, see-through gradient where the example's is solid black. Two causes in a 190-pixel
head: the matte only partly covers thin temple hair (so the grey card shows through), and its colour is
a mix of hair and the white wall. Two steps, both only when the old wall was lighter than the card's grey,
so every photo that was working is untouched:

1. `solidify`: near the head, a pixel more than 22 (full at 45) lightness points darker than the wall
   is made opaque, because it cannot be wall. This alone changed almost nothing, because the colour was
   still grey.
2. `darken_temples`: in the strip beside the face down to the top of the ear (face box x from 8 % to 92 %,
   down to 0.45 of the box height), grey-ish pixels (colour under 12 to 22) lighter than the person's own
   hair on top of the head are pulled 85 % of the way to it, through a feathered edge. A first version
   without the colour test and the feathering left a straight-edged dark block on the cheek and ear;
   that is why skin-coloured pixels are excluded.

Regression against the version before: hoodie, t-shirt, t-shirt chest crop and finished example 0.00
of 255 (identical), hoodie and t-shirt shrunk to small heads 0.00. Orange photo 0.82 (the temples).
A white-wall photo with a hijab (586 x 640), run internally only, came out clean, with no artefacts at the
scarf or the face. The hair strands of the example (fine curls) are still not reproduced: the source
head is 190 pixels wide.

## 28 Nov 2026 (later) — quality step for photos enlarged a lot

The owner compared the orange card with a card made from a larger file (black sweater) and saw visible
pixels/blocks when zoomed, then asked for a quality boost "within allowed limits" with the condition
that **the person's face must not change**.

What the blocks are: the source head is 190 px wide and the card needs 456, so the compression blocks of the
chat copy are enlarged 2.4 times. Nothing sharpened afterwards can remove them (the old unsharp mask in
`finish()` made them more visible).

Chosen: `enhance()` in `app.py`, the waifu2x `upconv_7` "photo" network (MIT, 1.1 MB per strength, run with
the `ncnn` CPU library, about 2 s for a 720 x 1280 photo). It runs on the person's colour channels after the cut-out
and before the resize to card size; the alpha (the cut-out's edge) is resized on its own, as before.
`noise1` (light) from an enlargement of 1.5 to 1.8, `noise3` (strongest block removal) above 1.8. Below 1.5
(every sharp or lightly enlarged photo) nothing changes. `PHOTO_PREP_ENHANCE_FROM=0` turns it off.

Why this network and not Real-ESRGAN / GFPGAN: the generative upscalers redraw detail from what they learnt,
so they can change a nose, an eyelid or a hairline, which an ID card must never do. This one was trained
to undo a shrink plus compression and produces smoother, cleaner versions of what is already there. Measured on the orange
photo: the low-pass (6 px blur) difference to the plain card is 0.23-0.37 of 255, so face shape, eyes, lips and skin tone
are unchanged; only the blocks and the noise go.

Tried and dropped: a larger alpha blur for the hair edge (it also softened the hairline for no gain); noise2
(no better than noise1 and noise3 in between).

Regression, all 24 photos of the test set against sync27: 14 photos below 1.5 enlargement are identical (0.00),
the 10 enlarged-a-lot ones changed by 0.3-1.8 of 255. Limits: skin on the strongest level is a little smoother
than the original (it is the blocks being removed), and fine curls that were never captured are not brought back.
The inspect warning for small heads now says the card is cleaned up and asks for the camera original.
Cost: image grows by about 25 MB (ncnn wheel with its own OpenMP + 2 models); the build has no new download.

## 28 Nov 2026 (evening) — Arabic without mirroring, every message in Arabic, photo-prep in modules

**Arabic keeps the layout.** The owner: switching to Arabic must not move things; only the writing changes,
like an ordinary site that offers both, and longer Arabic must get a bigger box, not be squeezed. So the page's
`dir` is now always `ltr` (`i18n.tsx`) and `rtl.css` does only: the Arabic font (Noto Kufi Arabic added to the
Google Fonts import, Segoe UI/Tahoma as fall-back), no letter-spacing (it breaks the joining of Arabic letters),
`unicode-bidi: plaintext` on text elements so each line reads right to left while English names and staff IDs keep
their order, a wider sidebar (290 px, 262 px under 1100, 290 px drawer on a phone) and growing boxes. Text stays
flush LEFT like the English, in one rule marked "alignment" in `rtl.css`; changing it to `text-align: start` puts
Arabic text against the right edge of its box. Measured in a browser (Playwright, mocked API): sidebar at x 0,
main column right after it, same rows in both languages; at 390 px width the page no longer scrolls sideways
(it did by 25 px in Arabic, 10 px in English, because of the top bar).

**Every message in Arabic.** The labels were translated, but the sentences that arrive from the API, the red
error boxes, the pop-up notices, the dialogs' own wording and what photo-prep says were not. New file
`lib/i18n-messages.ts` holds about 300 lines, written in the same Egyptian Arabic. `t()` now tries the exact
English sentence, then a template (a key written with `{id}`, `{name}` ... covers "Request #12 submitted to
HR." and any other number), then translates a multi-line message line by line (the validation list and the
"Reference:" line). The sinks translate: `{error}`, `{q.error}`, the toast (`action()`), the dialogs' titles,
labels, hints and buttons. The support e-mail to IT is left in English on purpose (the reader is IT).
A check that every sentence photo-prep can say has an Arabic line is `tests/test_quality_check.py`.
Missing before: the shoulders, busy-room and small-head sentences from photo-prep.

**photo-prep is now a package** (`photo_prep/`: config, image_io, face_detection, segmentation, edge_cleanup,
lighting, quality_check, enhancement, composition, pipeline) with `server.py` calling `photo_prep.check` and
`photo_prep.prepare`, plus `tests/`. Made by moving the existing functions, not rewriting them: the only code
that changed shape is `prepare()`, whose last steps became `composition.card_scale` and `composition.compose`.
Proof: for all 34 uploaded test files the old single file and the package give byte-identical JPEGs and
identical /prepare measurements, and identical /check answers (15 prepared, the others refused as before).
Also run from a copy laid out like the container (`server.py`, `photo_prep/`, `models/`), /health, /check and
/prepare answered. Docker was not run.
