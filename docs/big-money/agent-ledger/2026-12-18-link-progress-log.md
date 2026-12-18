# 2026-12-18 — Log where a bank sign-in stands (claude/link-progress-log)

W1 (connectors), diagnostics for Plaid Link.

## Why

After #194 was deployed, the owner started three Capital One sign-ins from the
iPhone within two minutes. The server's checks showed all three pending at
Plaid: none finished, none exited. So the person was stuck inside Plaid's or
the bank's pages, and the log could not say where.

## Changes

- `plaid/link-progress.ts`: from `/link/token/get`'s `link_sessions`, the
  latest event name, its view, any error type and code, and the exit status,
  all as Plaid's fixed codes. Logged as `plaid.link` only when it changes, so
  the 3 s and 20 s checks add a line only when the sign-in moves. Institution
  names, search text and messages are never read.
- `plaid/service.ts` reports it on each pending check and forgets it on
  completion; `logging/events.ts` allows the event; LOGS.md describes it.

## Checks

- Whole sync-server suite: 165 files, 2751 passed, 2 expected fail.
- The service test (one line for two identical checks, no institution name or
  search in the log) fails with the report call removed.
- Typecheck and lint clean.
- Not exercised: a real Link session's events. Needs a deploy and a new
  attempt; the next `plaid.link` lines are the evidence.
