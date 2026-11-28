# Architecture review notes

The supplied `CLAUDE.md`, `00_START_HERE.md` and `1_PROJECT_INSTRUCTIONS.md` are the project's build instructions. They bind implementation to the architecture PDF, fixed stack, staged phase plan, secure server-side sessions, shared Zod contracts, and least-privilege IT access. They are not product requirements to copy verbatim into the application.

## Workflow assets examined

- **WF1:** accepts signed events, uses an idempotency key, maps six event names to recipients/content, and returns a failure when email delivery fails. Its example event handler expects request and coordinator fields plus a portal link.
- **WF2:** calls `/internal/stale-requests`, groups known statuses into stage reminders, and escalates requests waiting at least 120 hours to Admin.
- **WF3:** sends Admin a message through an Error Trigger when a configured workflow fails.
- **WF4:** accepts a signed webhook, checks duplicates, calls `/internal/requests/:id/build-data`, asks Gotenberg for a print PDF, and uploads the PDF to `/internal/requests/:id/card-file` with an idempotency key and template metadata. It marks duplicate keys processed only after successful work.

WF1 and WF2 now read the Admin-configured group mailbox, Admin recipient and sender from a `delivery` object attached by the portal. Their environment values remain fallbacks. WF2 also reads the Admin reminder enable/threshold settings. SMTP credentials and signing keys remain deployment secrets.

## Items to resolve by their owning phase

1. Confirm WF4 must reject unrelated portal event names; the current graph verifies the signature and payload shape but proceeds without an explicit event-name check.
2. Review workflow duplicate storage: WF1 and WF4 use n8n workflow static data, whose persistence is only guaranteed for production active runs per the supplied workflow README.
3. Validate all status/event names and request fields against the architecture PDF section 17.
4. Obtain the referenced source card generator HTML; it was not among the attachments supplied for this task.
5. Keep workflow editing controls Admin-only and validate each configurable field against an allow-list before saving.
