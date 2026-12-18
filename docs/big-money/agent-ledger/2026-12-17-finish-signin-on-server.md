# 2026-12-17 — Finish bank sign-ins on the server (claude/finish-signin-on-server)

W1 (connectors), Plaid Link completion.

## Why

A Capital One sign-in started from the iPhone never completed. The server log
showed the Link token created, then a single completion check two minutes
later (still pending), then none. While the person is in Safari or the bank's
app, iOS suspends the Big Money web app, so its 3-second wait loop stops; it
woke once, briefly, and never again before Plaid's session ran out. A
successful sign-in the day before, from a device that stayed awake, had polled
normally. Completion depended entirely on the app staying open.

## Changes

- `sync-server/src/plaid/link-finish.ts`: the `plaid.link-finish` job.
  `POST /link` queues it (keyed by session, owner = profile) 20 s ahead; it
  calls the same completion as the route, retrying every 20 s for its first 30
  attempts and every 60 s after, until success, `plaid-link-exited`, a session
  that is gone, or the session's expiration (`PLAID_LINK_EXPIRED`).
  `completeLink` now holds what the complete route did (log `bank.linked`,
  schedule and run a refresh) and cancels a queued finish job, so the route and
  the job share one path. Registered in `background-jobs.ts`; the job type is
  allowed in `logging/events.ts`.
- `desktop-client/.../useBankConnections.ts`: the wait between checks ends
  early when the page becomes visible, and the connection list reloads, so
  coming back from the bank shows the result at once.
- PLAID.md describes both.

## Checks

- `vitest run src/plaid/link-finish.test.ts src/plaid/plaid.test.ts`: 130
  passed. The two router tests (server connects the bank while the app is
  away; the app finishing first cancels the job) fail with the enqueue removed.
- `BankConnections.test.tsx`: 94 passed; the new "checks at once when the
  person comes back" test fails with the early wake removed.
- Not exercised: a real Capital One sign-in on an iPhone. Needs the update
  deployed to the owner's server and a new attempt.

## Limits

The sign-in attempt from 17 December has expired at Plaid and cannot be
recovered; the owner has to connect again.
