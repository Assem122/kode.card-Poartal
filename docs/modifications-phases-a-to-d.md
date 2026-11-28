# KODE Card Portal — all modifications, Phases A to D

24 November 2026

## What this covers

Every change made to the KODE Staff ID Card Portal between 22 and 24 November 2026, in four phases. Phase A fixed what the code review found, Phase B built the real card, Phase C built the screens each role works in, and Phase D finished the email settings, the n8n workflows and the Admin dashboard.

The binding specification is `docs/architecture-addendum-v2.md` in the repository. Where it and the original architecture PDF disagree, the addendum wins, and each of its sections now carries a "Built in Phase ..." note saying what was actually delivered against it. `DECISIONS.md` records why each choice was made and `PROGRESS.md` records what was run to check it.

The code for all of this is in `/mnt/project-files/phase-d/card-id-phase-d.zip`, which is the whole repository as it stands after Phase D.

## Phase A — the code review fixes

The review found eight things that would have hurt in production. All eight were fixed.

| Area | What changed |
| --- | --- |
| Photo quality | Uploads are checked for real print resolution before they are accepted, and refused with a clear reason if they are too small |
| Photo history | A new `PhotoAsset` table keeps the coordinator's original and every edited version at full resolution, so a Marketing mistake is reversible |
| Fix and resubmit | A coordinator can correct a draft or a returned request and send it again, under an optimistic lock so two people cannot both win |
| Outbox delivery | A claimed email row is leased for five minutes, so a worker killed mid-send does not strand it; retries back off 1 min, 5 min, 15 min, 1 h, then 6 h, up to eight attempts |
| Sessions | An idle timeout and an absolute timeout, both enforced server-side; the session lives in an httpOnly cookie and no token is ever in browser storage |
| Rate limits | Global, login and upload limits, keyed IPv6-safely through `ipKeyGenerator` so one visitor with a large address range cannot walk around a limit |
| Storage paths | Uploaded files are stored under generated keys, never under anything a user typed |
| Tests | The first real test suite: contracts, the state machine, photo rules, permissions, the outbox and the rate limits |

## Phase B — the real card

The card is now rendered from your own generator page, and the colours are driven by the staff level.

**The card renderer.** A new workspace package, `packages/card-template`, draws both faces of the card as SVG. The same code draws the on-screen preview and the print file, so what a reviewer approves is what is printed: CR80 portrait, 54 × 85.6 mm with 1 mm bleed, embedded Montserrat, the KODE logo as vector.

**Staff levels decide the colours.** `StaffLevel` became an enum of four values: Blue Collar, White Collar, Supervisor / Senior, and Manager. A `LevelColorRule` row per level holds a front template and a back colour, and the Admin edits them in the console. The department no longer carries colours.

| Level | Front | Back |
| --- | --- | --- |
| Manager | Blue | Navy |
| Supervisor / Senior | Black | White |
| White Collar | Orange | Teal |
| Blue Collar | Orange | Maroon |

The resolved pair is copied onto the request when it is submitted, so changing a rule later never repaints a card that is already approved or printed.

**Look and feel.** Every colour in the web app is now a design token, defined once for light and once for dark. Dark mode follows the operating system, and the switch in the top bar (light, follow my device, dark) overrides it and remembers the choice in that browser. Inputs and selects are 44 px tall, buttons at least 42 px, and at phone width forms become a single column, the two card faces stack, and the buttons go full width. No Tailwind and no component library were added, as agreed.

**The coordinator does not see the card.** The new request page shows the form only. The card preview belongs to HR, Marketing and IT, who are the people judging the printed result.

## Phase C — roles and screens

Each role got the screen it actually needs, and the free-text job title became real data.

**Job titles belong to a department.** A new `JobTitle` table holds `name`, `departmentId` and `active`. The Admin cannot save a title without choosing its department. On the request form the Job Title list stays closed until a department is chosen, then offers only that department's active titles, and the API refuses any other. The request still stores the title as text in its snapshot, so renaming a title later never changes a card that is already printed. The migration backfilled the titles that existing requests were already using.

**The coordinator sees four steps.** HR Review, Marketing Review, Sent to Print, Printed, as a tracker with a coloured pill. Finished steps are green, the current step is navy, later steps are grey, and a returned request is amber with its reason. The internal status names did not change.

**HR reviews the front and may fix or return.** HR sees the card front only and can approve, return with a reason, or correct the printed text fields in place. Correcting is behind an Admin switch, `hrMayEdit`: with it on, HR edits through `PATCH /requests/:id/hr`, audited as `HR_EDITED` with a full before and after record, and only while the request is with HR. With it off, the only way back is a return. HR never touches the photo.

**Marketing uploads, then presses Send.** Downloading the untouched original, uploading the retouched version and pressing Send are separate actions, so a photo can be replaced as often as needed and every version is kept. Send is refused until an edited photo exists, so a card cannot go to print on the raw photo. Marketing can also return a request.

**IT prints from one page.** Search by employee ID, name, job title or department, tick the cards wanted, and download them as one merged PDF, up to 50 cards in a file. There is also "Mark selected printed". The PDF is rendered on demand through Gotenberg and streamed without being stored, so the database holds employee data only and the file always matches what the portal holds. Only IT and the Admin may download one.

**The old build pipeline is retired.** With the PDF built on demand, the automatic build after Marketing's upload is gone, and so are the `CARD_BUILDING` and `BUILD_FAILED` statuses, the stored card file, the internal build endpoints and workflow WF4.

## Phase D — email, workflows and the Admin dashboard

The single shared mailbox is gone: each stage now has its own recipient address, and one shared mailbox sends everything.

**Recipients and sender.** The Admin console holds four addresses — HR review, Marketing, IT print, and Administrator for alerts and escalations — plus one sender address, the Microsoft 365 shared mailbox. Mail passwords, the webhook signing secret, the internal key, the session secret and the database password stay in the deployment environment and are never shown in the portal.

A portal configured before this phase stored one `groupMailbox` and one `adminEmail`. Those are read as the HR, Marketing and IT addresses and the Admin address respectively, so an existing portal keeps mailing exactly the same people until the Admin splits them up.

**Addresses travel with the event.** Every outbox row carries `delivery.recipients` and `delivery.mailFrom`, so the workflow never has to ask the portal who to email, and a change in the Admin console applies to the next event without touching n8n. No credential is ever in a payload.

| Event | Goes to |
| --- | --- |
| `request.submitted` | The HR address |
| `request.hr_approved` | The Marketing address |
| `request.ready_to_print` | The IT address |
| `request.returned` | The coordinator who filed it |
| `request.printed` | The coordinator who filed it |
| Daily reminder per stage | That stage's own address |
| Anything waiting 5+ days, and workflow failures | The Administrator address |

**Workflows.** WF1 routes each event by stage and no longer carries the retired build-failure event. WF2 chases each stage at its own address every morning, has dropped the retired build statuses, and escalates anything waiting five days or more to the Admin. WF3 alerts the Admin address from the portal's own settings. WF4, the card builder, is deleted from the repository, along with a duplicated second copy of the workflow files under `docker/n8n/` and a one-off patch script that would have overwritten these changes. `infra/n8n/workflows/` is now the only place the three live workflows live.

**The Admin dashboard.** The Admin console opens on two panels. "Where the work is" counts each stage's queue, says how long the oldest one has waited, and shows the address that stage mails. "Email delivery" reports how many emails are waiting, how many failed, how many went out in the last 24 hours, and warns by name about any stage with no address set yet.

**Email retry.** A failed email can be put back in the queue one at a time or all at once. The retry only requeues the outbox row with its attempt counter reset; the worker still does the sending, so nothing is emailed inside a web request. An email that already went out cannot be sent twice, and every retry is audited.

## The API as it stands now

Everything under `/api` needs a session cookie, and every state-changing call needs the CSRF header. `/internal` is for n8n only and needs the internal key from a permitted address.

| Endpoint | Who | What it does |
| --- | --- | --- |
| `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout`, `GET /api/auth/csrf` | Everyone | Sign in, who am I, sign out, CSRF token |
| `GET /api/requests` | Everyone | The caller's queue for their role |
| `GET /api/requests/options` | Everyone | Portal switches the screens need, currently `hrMayEdit` |
| `GET /api/requests/departments`, `GET /api/requests/job-titles?departmentId=` | Coordinator | The dependent dropdowns |
| `POST /api/requests`, `PATCH /api/requests/:id`, `POST /api/requests/:id/submit` | Coordinator | File, correct and submit a request |
| `POST /api/requests/:id/photo`, `GET /api/requests/:id/photo` | Coordinator, Marketing | Upload a photo, fetch the original or the edited version |
| `PATCH /api/requests/:id/hr` | HR | Correct the printed fields, only while `hrMayEdit` is on |
| `POST /api/requests/:id/hr/approve`, `POST /api/requests/:id/hr/return` | HR | Approve to Marketing, or return with a reason |
| `POST /api/requests/:id/marketing/send`, `POST /api/requests/:id/marketing/return` | Marketing | Send to print once an edited photo exists, or return |
| `GET /api/requests/:id/print` | IT, Admin | One card as a PDF, built on demand |
| `POST /api/requests/print-file` | IT, Admin | Up to 50 cards in one PDF, built on demand |
| `POST /api/requests/:id/print` | IT | Mark a card printed |
| `POST /api/requests/:id/admin/return` | Admin | Return a card that is already ready to print |
| `GET /api/admin/dashboard` | Admin | Queue counts, oldest wait per stage and email delivery health |
| `POST /api/admin/notifications/:id/retry`, `POST /api/admin/notifications/retry-failed` | Admin | Put one failed email, or all of them, back in the queue |
| `GET`/`PATCH /api/admin/settings` | Admin | The stage addresses, sender, portal URL, reminder hours, switches and the WF1 path |
| `GET`/`PUT /api/admin/level-colors` | Admin | The colour rule per staff level |
| `GET`/`POST /api/admin/users`, `PATCH /api/admin/users/:id` | Admin | Accounts, roles, departments, password resets |
| `GET`/`POST /api/admin/departments`, `PATCH /api/admin/departments/:id` | Admin | Departments |
| `GET`/`POST /api/admin/job-titles`, `PATCH /api/admin/job-titles/:id` | Admin | Job titles, each tied to a department |
| `GET /api/admin/activity` | Admin | Recent workflow events, Admin changes and email attempts |
| `GET /internal/stale-requests`, `GET /internal/delivery-settings` | n8n | The reminder feed and the current addresses |

**Removed along the way:** the internal `build-data`, `card-file` and `render/:id` endpoints, and `POST /api/requests/:id/rebuild`. Nothing calls them any more because the PDF is built when IT asks for it.

## Settings, environment and the database

**Admin settings.** The stored settings object now looks like this, and is validated on every save:

```json
{
  "recipients": { "hr": "", "marketing": "", "it": "", "admin": "" },
  "mailFrom": "",
  "publicBaseUrl": "https://cards.example.com",
  "notificationsEnabled": true,
  "remindersEnabled": true,
  "reminderHours": 48,
  "hrMayEdit": true,
  "workflowEndpoints": { "eventRouter": "/webhook/portal-events" }
}
```

`groupMailbox` and `adminEmail` are gone, and a stored value for them is read as the new addresses. `workflowEndpoints.cardBuilder` is gone with WF4. A webhook path must be an internal `/webhook/...` path, so a saved setting can never point the portal at an outside host.

**Environment variables.** `GROUP_MAILBOX` and `ADMIN_EMAIL` were replaced by `MAIL_TO_HR`, `MAIL_TO_MARKETING`, `MAIL_TO_IT` and `MAIL_TO_ADMIN`. These are only a fallback for n8n when the Admin settings are still empty; the Admin values always win. `MAIL_FROM` is unchanged. `CARD_PDF_TIMEOUT_MS` was added in Phase C for the on-demand PDF. Everything secret stays here and never in the database or the UI.

**Database changes.** `PhotoAsset` (Phase A) keeps every photo version. `StaffLevel`, `FrontTemplate` and `BackColor` became enums and `LevelColorRule` was added (Phase B), with the resolved colours copied onto each request. `JobTitle` was added and `CardRequest` gained `jobTitleId` beside the printed `jobTitle` text (Phase C); the migration backfilled both from existing requests. Phase D added no tables: the recipients live in the existing `PortalSetting` row and the retries reuse the existing `Notification` outbox. The `CARD_BUILDING` and `BUILD_FAILED` values stay in the database enum so old rows still read, but nothing can move into them any more.

## What was verified, and how

After Phase D: `npm run build` and `npm run lint` clean, 15 unit tests, 30 database tests against PostgreSQL 16, and the rate-limit run, all passing.

| Checked by running it | Not run here |
| --- | --- |
| The whole request flow in a browser, from a coordinator filing a request with the dependent dropdowns to IT downloading the print file | n8n itself. WF1's routing was executed as a local stand-in that verifies the portal's signature and runs the workflow's own code node |
| The downloaded PDFs: one card is two pages of 56.13 × 87.46 mm with Montserrat embedded, two cards come back as four pages in one file | Gotenberg itself. The PDF path ran against a local Chromium stand-in on the same endpoint, because Docker cannot run in this environment |
| The four stage addresses and the sender saved, reloaded and read back; the dashboard counting the real queues and naming the stages with no address | Microsoft 365 or SMTP delivery. No email has actually left a mail server |
| Event routing end to end: HR's mail to the HR address, the photo mail to Marketing, the print-ready mail to IT, the printed mail to the coordinator, all from the shared mailbox | Docker Compose as a whole stack |
| Single and bulk email retry, checked in the database: status back to pending, attempt counter reset, the retry audited | |
| Dark mode and phone width on the new Admin panels | |

When you run it on your own machine, the three things to try first are: import the three workflows from `infra/n8n/workflows/` and set WF3 as the error workflow of WF1 and WF2; file one request and confirm the HR mail arrives at the HR address from the shared mailbox; and download a print file so Gotenberg gets its first real run.

## Open items for you

- [ ] **Rotate the secrets that were in the first delivered zip.** The session secret, the webhook secret, the internal key, the database password and the initial admin password were all in that archive. Change every one of them before the portal is used for real, and keep `.env` out of any zip or commit.
- [ ] **Fill in the four stage addresses and the sender** in the Admin console. Until a stage has an address, its events stay in the outbox instead of being sent, and the dashboard names the stage.
- [ ] **Import the three workflows** from `infra/n8n/workflows/` into your n8n, set the SMTP or Microsoft Graph credential on each email node, and set WF3 as the error workflow of WF1 and WF2. Keep the Admin setting `workflowEndpoints.eventRouter` the same as WF1's webhook path.
- [ ] **Give n8n the shared variables:** `PORTAL_WEBHOOK_SECRET` and `PORTAL_INTERNAL_KEY` identical to the portal's, `PORTAL_BASE_URL`, `NODE_FUNCTION_ALLOW_BUILTIN=crypto` and `N8N_BLOCK_ENV_ACCESS_IN_NODE=false`.
- [ ] **Keep card fields in English.** The embedded Montserrat subset is basic Latin only, with no Arabic and no accented letters, so an Arabic name would not render on the card.

One decision is still yours to make rather than mine: whether HR keeps the ability to correct a request, or only returns it. Both work today and the `hrMayEdit` switch decides, so you can try it either way before settling.
