# Progress

| Phase | Scope | Status |
|---|---|---|
| 0 | Repo, tooling, Docker, validated environment, logging, health | Complete in source; Compose syntax checked; Docker build stopped with filesystem `EIO` errors and no containers started |
| 1 | Auth, users, roles, departments, access rules | Login, secure session, lockout, Admin account and department management implemented; live DB verification pending |
| 2 | Contract, data model, transitions, policies, audit, outbox | Initial model, Zod contracts, transition service, audit and notification outbox implemented; unit and HTTP integration tests pass |
| 3 | Coordinator form, preview, photo upload, card data | Dynamic form and preview, photo type/size/dimension checks, 47:50 crop and JPEG normalization implemented; original card template was not supplied |
| 4 | HR, Marketing, IT screens, queue, archive, Admin | Role-specific live queues, photo flow, print/archive, reasoned IT corrections and Admin account/settings/activity controls implemented |
| 5 | Outbox, internal API, rendering, existing n8n, reminders | Signed outbox, private stale/build/render/PDF APIs, Admin workflow paths and configurable delivery settings implemented; Compose now connects to the owner's n8n over `kode-automation`; live container/email run pending |
| 6 | Hardening, backup, pilot | Local hardening and tests in place; backup/restore and pilot verification remain |

## Phase A of the review plan (23 November 2026)

| Item | State |
|---|---|
| Secrets shared in the package | `.env` and `.setup-credentials.txt` removed from the repository. **The owner must rotate every value.** |
| Photo quality (was shrunk to 470 x 500) | Full resolution kept, minimum 556 x 591, EXIF stripped by re-encoding |
| Marketing overwrote the original photo | Both versions stored as `PhotoAsset` rows; Marketing downloads the untouched original |
| Returned request was a dead end | `PATCH /requests/:id` lets the owning coordinator fix fields and resubmit, fully audited |
| Outbox row stuck in PROCESSING | Five-minute lease, reclaimed automatically |
| Retries gave up in about a minute | 1 min, 5 min, 15 min, 1 h, 6 h with eight attempts |
| Two open requests per employee | Partial unique index |
| IT could edit card data | Endpoint and screen removed; editing is Admin and owning coordinator only |
| Photo and PDF downloads broken outside Docker | Storage keys resolved to absolute paths, escape-proof |
| Web build failed on Linux | Both Linux Rollup binaries declared in the web workspace |
| Thin test coverage | 18 database-backed tests plus 15 unit tests, all passing |
| Smaller items | Global limit 300/min, upload limit per user, constant-time CSRF compare, 30-minute idle and 12-hour absolute session, `/healthz` and `/readyz`, real actor name in email payloads, request deep links |

Verified here by running: `npm ci`, `npm run build`, `npm run lint`, `npm test` (15 unit) and the
database suite against PostgreSQL 16 (18 tests). Not verified here: Docker Compose, n8n, Gotenberg
and SMTP, which need the owner's machine.

## Open inputs

- Complete a live review of the supplied workflow payload contract and exercise all four n8n workflows against real containers.
- Confirm the real staff card HTML/logo/fonts; the named generator HTML is not among the supplied attachments.
- Add real shared mailbox, Admin email, SMTP and database credentials when available.
- Default portal entry point is the architecture's same-origin host port `80`; `APP_PORT` can override it for a local machine where port 80 is occupied.
- Docker Desktop's engine became unresponsive during image extraction/build, so container startup, DB migrations, and `/health` through Nginx could not be checked.
- Company SMTP credentials and real shared/Admin mailbox addresses are still needed for email delivery.
- The supplied card generator HTML/logo/fonts were not among the inputs; the build render currently uses a temporary KODE card layout.
- IT may correct only card-visible fields before print; the action requires a reason, optimistic lock and audit snapshots, then starts a new card build.

## Phase B — card design, levels and theme (done)

| Item | State |
|---|---|
| The real card design | `packages/card-template` draws both faces from the generator layout: KODE logo, Montserrat, photo frame, divider, employee ID |
| Preview matches the print | The same renderer feeds the portal preview and the Gotenberg print file |
| Staff levels | `BLUE_COLLAR`, `WHITE_COLLAR`, `SUPERVISOR_SENIOR`, `MANAGER`, migrated from the old free text |
| Colours by level | Manager blue/navy, Supervisor-Senior black/white, White Collar orange/teal, Blue Collar orange/maroon, all editable in the Admin console |
| Colours are frozen on submit | The resolved pair is stored on the request; later rule changes never repaint a card under review |
| HR sees the front only | Front-only preview dialog |
| Coordinator sees no card | The new request page is data entry only; the preview is for HR, Marketing and IT |
| Navy-to-white palette | Every colour is a theme token; the old hard-coded greys are gone |
| Dark mode | Follows the operating system, with a light/system/dark switch in the topbar |
| Larger fields | Inputs and selects are 44 px tall with 14.5 px text; buttons are at least 42 px |
| Mobile | Single-column forms, stacked card faces, full-width actions, 44 px touch targets |

Verified here by running: `npm run build`, `npm run lint`, `npm test` (12 unit), the database suite
against PostgreSQL 16 (19 tests plus the rate-limit run), and a real browser pass: a coordinator
submitted a card with a photo, each of the four levels was previewed, and HR opened the front-only
review, in light mode, dark mode and at phone width. Not verified here: Docker Compose, n8n,
Gotenberg and SMTP, which need the owner's machine.

## Phase C — roles and screens (done)

| Item | State |
|---|---|
| Job titles | Belong to a department, managed in the Admin console; a title from another department is refused |
| Request form | Department first, then its job titles; the job title field stays closed until a department is chosen |
| Coordinator statuses | HR Review, Marketing Review, Sent to Print, Printed, as a four-step tracker with colour indicators |
| HR | Approve, return with a reason, or correct in place while the Admin switch `hrMayEdit` is on |
| Marketing | Download the untouched original, upload the retouched photo, replace it as often as needed, then Send |
| IT | Search by name, staff ID, job title or department, select several cards, download them as one PDF |
| Card files | Built on demand and never stored; the old build workflow, its statuses and its internal endpoints are gone |

Verified here by running: `npm run build`, `npm run lint`, `npm test` (12 unit), the database suite
against PostgreSQL 16 (25 tests), and a browser pass of the whole flow: a coordinator filed a
request with the dependent dropdowns, HR previewed the front and approved, Marketing uploaded the
edited photo and pressed Send, and IT searched, selected and downloaded the card. The downloaded
files were checked: one card is two pages of 56.13 x 87.46 mm with Montserrat embedded, and two
cards come back as four pages in one file.

Not verified here: Gotenberg itself. The PDF path was exercised against a local Chromium
stand-in that speaks the same Gotenberg endpoint, because Docker cannot run in this environment.
n8n, SMTP and Docker Compose still need the owner's machine.


## Phase D — email settings, workflows and the Admin dashboard (done)

| Item | State |
|---|---|
| Recipients | One address per stage (HR, Marketing, IT, Admin) in the Admin console; old settings are read as the previous shared address |
| Sender | One shared mailbox (`mailFrom`), set in the Admin console; credentials stay in the environment |
| Events | Every outbox payload carries the stage addresses and the sender, so a change applies to the next event |
| WF1 | Routes each event to its stage's address; the retired build-failure event is gone |
| WF2 | Chases each stage at its own address, escalates anything waiting 5+ days to the Admin, no build statuses |
| WF3 | Alerts the Admin address from the portal's settings |
| WF4 | Deleted, along with the duplicated `docker/n8n/` copy of the workflows |
| Admin dashboard | Queue counts with the oldest wait per stage, the address for each stage, and email delivery health |
| Email retry | One failed email or all of them can be put back in the queue; a sent email cannot be sent twice |

Verified here by running: `npm run build`, `npm run lint`, `npm test` (15 unit tests), the database
suite against PostgreSQL 16 (30 tests plus the rate-limit run), and a browser pass of the Admin
console: the four stage addresses and the sender were saved and read back, the dashboard counted
the real queues and named the stages that had no address, and both the single and the bulk email
retry were used and checked in the database. One card was then walked from submit to printed, and
each event was routed by WF1's own code: HR's mail to the HR address, Marketing's to the Marketing
address, the print-ready mail to IT, and the printed mail to the coordinator, all from the shared
mailbox.

Not verified here: n8n itself, Microsoft 365 or SMTP delivery, Gotenberg and Docker Compose. The
WF1 routing was run as a local stand-in that verifies the portal's signature and executes the
workflow's own code node, because n8n cannot run in this environment.
