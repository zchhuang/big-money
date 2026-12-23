# What the Server Logs

How to answer "X isn't working" from the log. Plan:
`plans/w8-4-diagnostics.md`. Decision:
[ARCHITECTURE_LEDGER L059](ARCHITECTURE_LEDGER.md).

## Where it is

| Server                                | Log                         |
| ------------------------------------- | --------------------------- |
| The real one ([SERVER.md](SERVER.md)) | `~/BigMoney/server.log`     |
| Test and development servers          | The terminal that runs them |

`~/BigMoney/big-money logs` shows the last 60 lines. At 20 MB the file is
renamed to `server.log.old`, the next time `big-money` starts the server.

## For agents

When the owner says something in the app is not working, read the log before
asking for database rows or guessing from the code.

1. Read `~/BigMoney/server.log` with `grep` and `tail`. The owner allows this
   (2026-12-17). It covers the log, and `server.log.old`, only: the rest of
   `~/BigMoney` stays off limits, as do requests to the real server.
2. Find the lines about it with the tables below, then follow one `req`, `job`,
   `conn` or `round` through the file.
3. Say what the lines show and what they cannot. If a kind of line is missing
   altogether, the server may be running a version from before it was added
   (most were added on 2026-12-16).
4. Keep real lines out of PRs, commits and docs: they say when the owner did
   what. Show lines from a demo run instead.
5. If the log could not answer, say which line was missing and propose it.

## A line

```text
2026-12-17T00:42:06.380Z info ai.round task=categorize … answered=1 … req=4f68084f
```

The time (UTC), the level, the event, then `name=value`. `warn` is something
that did not work, `error` is something nobody expected. `?` is a value the log
does not accept.

IDs tie lines together. They are made up, or a digest, and name nothing:

| ID      | Same on every line about                                                  |
| ------- | ------------------------------------------------------------------------- |
| `req`   | one request                                                               |
| `job`   | one background job; `queued=` on the `job.queued` line is the same ID     |
| `conn`  | one bank connection, always the same for that connection                  |
| `round` | one round of asking the AI, in the server (`ai.round`) and app (`ai.app`) |

```bash
grep 'ai\.' ~/BigMoney/server.log | tail -20
```

```bash
grep -E ' (warn|error) ' ~/BigMoney/server.log | tail -20
```

## Categorizing

- **`ai.round`**: one for each time the app asked about transactions.
  - `asked`: how many. `categories`: how many it could choose from.
  - `skipped`: not asked about, and `skipped_why`, such as `person:3,transfer:1`.
  - `sent`: different questions sent to the model now. `remembered`: answered
    from an earlier round.
  - `answered`, `abstained` (the model was not sure), `invalid` (an answer that
    is no category), `left` (not reached).
  - `stopped` and `problem`: why it ended early, as in
    [INFERENCE.md](INFERENCE.md). `stopped=off`: AI is off.
- **`ai.call`**: one request to the model, with its outcome and time.
- **`ai.app`**: what the app did. `step=asked`: what waited, what the owner's
  rules answered (`by_rule`) and what is now suggested. `step=applied`: how many
  were categorized, could not be (`failed`) and are still open (`left`).
  `trigger`: `review` (Review was open), `chosen` (Categorize was pressed) or
  `arrivals` (after a bank sync). What a person accepts one by one in Review is
  not counted.

| Seen                                        | Means                                                        |
| ------------------------------------------- | ------------------------------------------------------------ |
| No `ai.round`, `ai.app` with `waiting=0`    | Nothing to ask about: rows with no bank record are not asked |
| No `ai.*` at all                            | The app never asked, or could not reach the server           |
| `answered=0`, high `abstained`              | The model ran and was not sure                               |
| `answered=0`, high `skipped`                | The rules on what may be sent left them out                  |
| `ai.round` with answers, `ai.app applied=0` | Answered, then not applied in the app                        |

| `skipped_why`      | The transaction                                             |
| ------------------ | ----------------------------------------------------------- |
| `not-on-record`    | is not in this profile's bank records                       |
| `removed`, `zero`  | was taken back by the bank, or is for nothing               |
| `own-transfer`     | is one side of a transfer between the owner's accounts      |
| `transfer`         | is a transfer, says the bank                                |
| `transfer-unknown` | may be a transfer: the bank does not say                    |
| `no-merchant`      | names no one                                                |
| `person`           | is with a person                                            |
| `not-recognized`   | is with a business the bank's data provider does not know   |
| `names-anyone`     | speaks of a payment app, check or bill pay: may be a person |
| `no-name`          | has no word left once numbers and dates are cut             |

## Banks

- **`plaid.call`**: one request to Plaid. A failed one has Plaid's `error_type`
  and `error_code`, or `errno` when Plaid was not reached. `request_id` is
  random and is what Plaid's support asks for.
- **`bank.linked`**, **`bank.removed`**: a connection was made or signed in to
  again, or removed.
- **`bank.refresh`**: one refresh. `collected` and `skipped` by product;
  `code`, and `action`: what the owner must do (`reauthorize`: sign in again;
  `wait`: nothing).
- **`bank.ingest`**: how what was read joined the records here. `rejected` are
  rows that could not be read.
- **`plaid.link`**: where a bank sign-in stands, written each time it changes
  while the server waits for it. `sessions` and `finished` count Plaid's Link
  sessions for it; `step` is Plaid's last event (`OPEN_OAUTH` means the bank's
  own sign-in page opened, `ERROR` and `EXIT` are what they say), `view` the
  screen Link was on, `error_type` and `error_code` any error, `exit` how the
  person left. All are Plaid's fixed codes, never a name or a search.
- **`plaid.webhook`**: Plaid said something is new. `refused`: not signed by
  Plaid, which anyone on the internet can cause.

Linking a bank is `plaid.call` with `linkTokenCreate`, then `linkTokenGet` (and
`plaid.link` as the sign-in moves) until the person is done, `itemPublicTokenExchange`, `itemGet`, `accountsGet`, then
`bank.linked` and a `job.queued` for the first refresh.

## Market data

- **`market.request`**: one request to a market-data provider (`tiingo` or
  `alphavantage`) and its `call` (`search`, `quote`, `meta`, `daily`,
  `intraday`). `refused`: our own limit stopped it, so nothing was sent;
  `code` says why (`LIMIT_REACHED`, or after a request `RATE_LIMITED`,
  `KEY_REFUSED`, `PLAN_REFUSED` (the key's plan has no intraday bars),
  `NOT_FOUND`, `NO_INTRADAY`, `UNAVAILABLE`). `symbols` is how many tickers it named, never
  which. See [MARKET_DATA.md](MARKET_DATA.md).
- **`market.refresh`**: one run of the nightly refresh (`kind: nightly`) or of
  the backfill of held securities (`kind: backfill`): how many tickers it had
  to do (`symbols`), and how many were `current`, `updated`, `backfilled` or
  `failed`.

## The server

- **`server.start`**, **`server.features`** (Plaid and backups on or off),
  **`server.ready`**, **`server.stop`**. A start without a `server.stop` before
  it was a crash, a power cut or a kill.
- **`migration.run`**: one change to the database, then **`migration.done`**.
  After a failure the last `migration.run` is the one that failed.
- **`http.request`**: a request to the API, with the route as it is in the code
  (`/plaid/items/:id/refresh`), its status and our reason for refusing it. `*`:
  refused before a route was chosen. Screens and `/health` are left out.
- **`job.queued`**, **`job.start`**, **`job.end`**: background work. `next` is
  `retry` (in `retry_s` seconds), `failed` or `dead` (tried enough times).
- **`backup.written`**, **`backup.pruned`**. A failed backup is the `job.end` of
  `backups.run`, with its code; the sentence beside it is in
  [BACKUP.md](BACKUP.md).
- **`server.error`**: an error nobody expected: its class, where in the code it
  was thrown, and the system's code. `fatal=true`: the server ended. In a built
  server the place is a line of the build.

## What is never in it

Names of people, payees, banks, accounts or categories, descriptions, amounts,
balances, emails, passwords, keys, tokens, addresses with their IDs or queries,
bodies, and any sentence from a provider. The model's name from Settings is the
only text a person typed.

This holds because a line can only carry the fields in
`packages/sync-server/src/logging/events.ts`, each with a check. To see a whole
error, with everything in it, start a **development** server with
`DEBUG=actual-sensitive:*`.

A few older sentences without a time are still printed beside the events: about
backups, and by Actual's other bank connectors.

## Adding a line

1. Add the event to `events.ts`. Give every field the narrowest check in
   `fields.ts`: a closed set, a count, a code. Never a field for free text.
2. Call `log.info`, `log.warn` or `log.error` from the service that decided, or
   `logUnexpected` where an error is swallowed. Never `console.*`.
3. Explain it here. `events.test.ts` tries private values on every field.
