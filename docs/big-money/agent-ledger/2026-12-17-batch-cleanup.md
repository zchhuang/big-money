# 2026-12-17 — Cleanup after the budget batch (claude/batch-cleanup)

**Workstream:** W8. No product change.

## Changes

- SERVER.md says how the owner's phone reaches the server through Tailscale. It
  said only the Mac could.
- Two decisions were both L053. The one on what a log line holds (#174) is now
  L059; the one on suggested categories keeps L053. The entry
  `2026-12-16-w8-4-server-log.md` still says L053 and means L059.
- A server test failed now and then: it looked for `1234` anywhere in an answer
  that holds random IDs. It now looks for the mask itself.

## Checks

- The changed test file passes. Typecheck and lint are clean.
