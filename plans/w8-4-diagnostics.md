---
slug: w8-4-diagnostics
status: in-progress
created: 2026-12-16
---

# W8.4: Answer "X isn't working" from the log

## Purpose

When the owner says something is not working, the answer should be in a log, not
in database rows read with their permission. On 2026-12-16 categorizing seemed
broken and the server log held nothing about it: every AI call was stored as
`ok`, whether the model had answered or said it was not sure. When this is
finished, one command or one screen shows what was asked for, whether it ran,
what it decided and why it stopped, and can be shared without giving anything
private away.

## Requirements

- From the owner (2026-12-16): "it's hard to diagnose issues because I don't log
  errors / info statements through the app, let's start a track to remedy that".
- A log never holds secrets, names of people, payees, banks or categories,
  descriptions, amounts, balances, emails, bodies or query strings. Fields are
  listed in advance; text is not cleaned afterwards.
- Nothing is sent to any outside service.
- The logger already in the repo, not a new dependency.

## What was logged before (audit, 2026-12-16)

- **Requests:** Actual's own routers only. `/plaid`, `/financial`, `/inference`,
  `/alerts` and `/backups` logged none. The path was doubled
  (`/sync/sync/sync`), and a request refused for its session left no line,
  because the logger ran after the check.
- **AI:** nothing. `inference_usage` has each call's outcome, not what was
  answered, abstained or skipped.
- **Plaid:** one warning, when queueing a refresh failed. Error codes went to
  the job's row only, and Plaid's `request_id` nowhere.
- **Swallowed errors:** the `/inference`, `/plaid`, `/financial` and `/alerts`
  routers answered 500 and dropped the error.
- **Error text in the log:** a failed migration, a sync request that could not
  be read and a failed file write were printed whole. An error no router caught
  reached Express, which prints its text, and a JSON error quotes the body.
- **A port in use:** the server printed "Listening" and stayed up, listening to
  nothing.
- **Jobs and backups:** plain sentences, most without a time.
- **The app:** `loot-core` writes to the browser's console. Nobody sees it.
- **Size:** `~/BigMoney/server.log` is put aside at 20 MB, but only when
  `big-money` starts the server, and one old file is kept.
- **Left as they are:** Actual's other bank connectors print their own lines.
  They log statuses and paths, and the owner uses Plaid only.

## Decisions

1. **How private data is kept out**
   Decision: every line is an event in `logging/events.ts`, and every field has
   a check that accepts a closed set or a narrow shape. Anything else is
   written as `?`.
   Trade-off: a new code shows as `?` until it is listed. Cleaning free text
   was rejected: it fails open.
2. **Format**
   Decision: one line of `name=value`, for reading with `grep` and for the
   filter in milestone 2.
   Trade-off: less handy for tools than JSON, which is harder to read.
3. **What an unexpected error may say**
   Decision: its class, its system code and the place in our code. The whole
   error goes to `DEBUG=actual-sensitive:*`, as before.
   Trade-off: sometimes the message would have been the quick answer.
4. **What only the app knows**
   Decision: the app tells the server how a round went, in counts, over
   `POST /inference/app-report`. The budget is the app's, so the server cannot
   see what was applied.
   Trade-off: lost when the server is away, which is what milestone 3 is for.

## Milestones

### 1. The server's log answers for AI, banks, startup and backups

- Change: `sync-server/src/logging/`, request IDs, and the events in
  `docs/big-money/LOGS.md`.
- Acceptance: for one categorizing round and one bank refresh, the log alone
  says whether it was asked for, ran, what it decided and why it stopped.
- Verification: `yarn workspace @actual-app/sync-server test src/logging src/request-log src/plaid/call-log src/inference`

### 2. Reading it: `big-money logs` by area and level, and rotation

- Change: `logs ai`, `logs bank --problems`, `logs --req ID`; the log is put
  aside by size while the server runs, with a few old files kept.
- Acceptance: the owner finds the last failed bank refresh with one command,
  and the files never pass a fixed total.
- Verification: tests of the filter and the rotation in `bin/__tests__/`.

### 3. The app's own errors

- Change: unexpected errors and key events in the browser and the Mac app go to
  a bounded local list through the same kind of field checks, and to the server
  log when it can be reached.
- Acceptance: an error thrown on a screen is in the list, with its place and
  without its text.
- Verification: a unit test of the list, and a browser check.

### 4. Diagnostics in Settings

- Change: a plain section with recent problems and "Copy diagnostics". Ask the
  owner before anything more than that.
- Acceptance: what is copied is enough to answer a question and holds nothing
  from the list above.
- Verification: a test on the copied text, and screenshots.

## Out of scope

- Sending logs or crash reports anywhere.
- Charts, metrics and tracing.

## Risks

- More lines means the file fills sooner, and it is only put aside at a start.
  Milestone 2 ends that.
- A field check that is too strict hides a new code behind `?`. It shows in the
  log, and the fix is one line.

## Progress

- [x] Milestone 1
- [ ] Milestone 2
- [ ] Milestone 3
- [ ] Milestone 4

## Surprises

- The tests caught the first version of two checks letting a token's shape and
  a one-word name through. Reason codes now have to begin with a known word.
- The server already put its log aside at 20 MB, at a start.
