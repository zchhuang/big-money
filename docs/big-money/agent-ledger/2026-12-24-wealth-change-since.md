# 2026-12-24 — Wealth says when a change does not cover every account (claude/wealth-change-since)

- **Task:** the daily improvement run of 2026-12-24 (W9.1). The header's
  "past year" adds up every account's changes, but an account added within the
  year counts only from the day it was added, and nothing said so beside the
  figure. Investment accounts linked lately are the usual case.
- **Changes:** `joinsSince` in `shared/wealth/wealthModel.ts`, taken out of
  `buildSeries`, which uses it too. `WealthContent` marks each change that
  starts before an account was added with "*", and one note names those
  accounts and their days. The figures are unchanged.
- **Decision:** the "*" and note follow Portfolio's gain, which marks costs it
  leaves out the same way. DESIGN.md, Wealth (home).
- **Limits:** the balance sheet's own changes, "What it's made of" and "What
  moved it" carry no mark.
- **Also looked at:** 29 pages of 1.13.0 on an invented household, desktop and
  phone: no console or page errors but a 404 for a ticker the fixture lacks.
- **Checks:** in the PR.
- **Not verified:** the owner's accounts.
