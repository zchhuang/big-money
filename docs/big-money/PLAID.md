# Plaid Infrastructure

This fork adds an opt-in Plaid module to Actual's existing local sync server.
It uses the official `plaid` Node SDK (the supported `plaid/legacy` interface),
the existing authenticated sessions, and SQLite migrations. No additional cloud
application or database is required. Plaid itself remains an external service.

## Local Setup

Run from the repository root with Node 24+:

```sh
node .yarn/releases/yarn-4.17.1.cjs install --immutable
node bin/setup-plaid.mjs
```

The setup command creates `.env.plaid` with an independent random 256-bit
storage key and owner-only permissions. It preserves existing configuration.
Add your Sandbox client ID and secret from the [Plaid Dashboard](https://dashboard.plaid.com/),
and set `PLAID_ENABLED=true`. Do not paste credentials into chat, frontend code,
or Git. Sandbox uses simulated accounts; Production requires Plaid product access.

Start both the local web app and sync server:

```sh
node --env-file=.env.plaid .yarn/releases/yarn-4.17.1.cjs start:server-dev
```

Open `http://127.0.0.1:5006`, sign up for an account, and create/upload a
budget to the server. The initial local-only budget mode is not sufficient for
these server routes. Server storage lives in `.local-data/`. The frontend dev
server also runs on port 3001; use port 5006 for the same-origin server endpoints.

## Guided Sandbox Kickoff

For first-time credential setup, run this repeatable wizard from the repository root:

```sh
bash bin/setup-plaid-sandbox.sh
```

Sign in or create a developer account in the Plaid Dashboard, then open its
API Keys section and copy `client_id` and the **Sandbox** secret into the hidden
terminal prompts. The wizard initializes this checkout's local storage and
preserves any existing encryption key. It keeps the integration disabled until
validation succeeds. It refuses to overwrite a Production environment.

The check creates a Hosted Link token and a disposable synthetic bank Item,
exchanges its public token, reads accounts and an initial transaction page,
and removes the Item. Its output contains counts and safe error codes, not
credentials. An initially empty transaction page can mean history is preparing.
This does not test browser completion, institution-specific OAuth, Fidelity
access, or Production permissions, and it does not import into your budget.

Run the check again independently:

```sh
node --env-file=.env.plaid .yarn/releases/yarn-4.17.1.cjs workspace @actual-app/sync-server plaid:check
```

The command rejects Production before contacting it and attempts cleanup if
retrieval fails after exchange. If cleanup itself fails, inspect temporary Items
in your Plaid Dashboard. After the wizard succeeds, start or restart the server
with the configured environment; an already-running server does not reload keys.
Each worktree has its own ignored `.env.plaid` and local storage. Coordinate the
server port when running more than one checkout.

### Investments coverage check (W1.2)

`plaid:check-investments` links a disposable Sandbox Item with Investments at
First Platypus Bank (`ins_109508`), reads holdings and up to two years of
investment activity, prints a coverage report and removes the Item. Like
`plaid:check`, it refuses Production before any request and starts no billed
product. Sandbox is free.

```sh
node --env-file=.env.plaid .yarn/releases/yarn-4.17.1.cjs workspace @actual-app/sync-server plaid:check-investments
node --env-file=.env.plaid .yarn/releases/yarn-4.17.1.cjs workspace @actual-app/sync-server plaid:check-investments --user <Sandbox Studio username>
```

The report holds only counts, booleans and dates, so it is safe to paste.

- **Per account** (sorted by type, never named): holdings, how many have a
  cost basis, tax lots or a vested quantity, short positions, and activity
  count with its first and last date.
- **Securities by type:** with a close price, ticker or FIGI, plus cash
  equivalents, options and fixed income.
- **Activity:** total, window, months of history, counts by type and subtype,
  whether history was still loading (`PRODUCT_NOT_READY` on all five tries,
  with a growing wait), and Plaid's fallback-Item flag.

It never prints an identifier, name, ticker, quantity or amount.

- **Free text cannot get through.** A type or subtype outside Plaid's
  documented values prints as `other`, and a missing one as `(none)`.
- **Gaps are reported as gaps.** A history that never became ready reports no
  partial rows, and a read stops after 100 pages.
- **Dates can still say something.** Per-account first and last activity
  dates hint at when an account opened and was last used. Check them before
  pasting a real report.

Sandbox result (2026-12-11, default user):

- Investments returned a 401(k) and an IRA among 14 accounts. All 13
  holdings had a cost basis, 3 had tax lots, 1 a vested quantity, and 1 a
  short position.
- 13 securities: none with a close price or FIGI, 11 with tickers.
- 1,169 activity rows over 24 months, of types buy, sell, cash and fee
  (subtypes include contribution, dividend, interest and account fee).
- History was ready at once. Sandbox dates one row a day past the request's
  end date.

The same report on a real Fidelity Item is the W1.2 validation evidence. It
needs the user's Production access and their billing decision first (W1.2
plan, decision D3), so this command does not run against Production yet.
Before it does, its retry budget (about 20 seconds) must grow: a newly linked
real Item can take minutes to load history. Holdings are not retried
either.

Use `user_good` / `pass_good` when the Sandbox Link flow asks for test bank
credentials. Sandbox does not require your real bank login. Sources:
[Plaid Quickstart](https://plaid.com/docs/quickstart/) and
[Sandbox overview](https://plaid.com/docs/sandbox/).

## Connection Flow

All routes below are under `/plaid`. Supply `X-Actual-Token` with a session
token from an account log-in. Items belong to a financial profile, not to a
budget (since 2026-12-08): no `X-Actual-File-Id` is needed, one connection
serves every budget of the profile, and another profile's Items answer as not
found. The profile is the person's personal one, or `X-Actual-Profile-Id` when
they are a member of it; any other answers 403 `profile-access-denied`. Items
are scoped to the profile and environment, and link sessions to the profile
that began them (see [PROFILES.md](PROFILES.md)). This initial implementation targets one local
server process, not a replicated deployment.

1. `GET /status` reports configuration and enabled product lists (session required).
2. `POST /link` with `{}` creates a Link token, a persisted session, and a Hosted
   Link URL. Open the returned `data.url` in your browser. We use Hosted Link so
   no new app UI or iframe/CSP changes are required for initial setup.
3. After success, `POST /sessions/<sessionId>/complete` with `{}`. The server
   obtains the one-time public token directly from Plaid for this session,
   exchanges it, encrypts the access token, and retrieves Item/account data.
   HTTP 409 means Link is still pending; retry after the session completes.
   The server also completes the session by itself: `POST /link` queues a
   `plaid.link-finish` job that does the same thing every 20 seconds (every
   minute after the first ten), until it succeeds, Link is left
   (`plaid-link-exited`) or the session expires. A connection therefore does
   not depend on the app staying open, which an iPhone does not allow while
   the person is at their bank. Completing it from the app cancels the job.
4. `GET /items` lists connection metadata, consented/available products, and status.
5. Reconnect with `POST /link` and `{"itemId":"..."}`, then complete that session.
   Update mode keeps the existing access token. Adding a product to an
   existing Item is covered in "Products and billing" below.
6. `DELETE /items/<itemId>` revokes the Item at Plaid before deleting its local
   credentials and records. Disconnect before deleting an entire budget; deleting
   local data alone does not cancel Plaid product billing.

The client never receives long-lived Plaid access tokens. Link tokens and Hosted
Link URLs are short-lived credentials and must not be logged or shared.

### Connecting Different Financial Institutions

The default Link flow requires Transactions and asks consent for Investments
and Liabilities without initializing them. This avoids requiring every
institution to support every product.
For investment-only brokerages, use `POST /link` with `{"product":"investments"}`.
For a debt-specific connection, use `{"product":"liabilities"}`. A selected
product must be in the configured required, optional or consented product
lists.

### Products and billing

**Decision (user, 2026-12-11, W1.2 plan D3):** a default Link puts Investments
and Liabilities in Plaid's `additional_consented_products`, not in
`optional_products`.

How Plaid bills each list:

| Setting                                                        | Link field                      | Billed from                                         |
| -------------------------------------------------------------- | ------------------------------- | --------------------------------------------------- |
| `PLAID_PRODUCTS` (default `transactions`)                      | `products`                      | Item creation                                       |
| `PLAID_OPTIONAL_PRODUCTS` (default empty)                      | `optional_products`             | Item creation, wherever the institution supports it |
| `PLAID_CONSENTED_PRODUCTS` (default `investments,liabilities`) | `additional_consented_products` | The first call to that product's endpoint           |

Investments is two monthly subscriptions per Item while its access token
exists:

- Holdings starts at initialization or the first holdings call.
- Investments Transactions starts at the first activity call.

The user approved calling investment activity. Only `/item/remove` ends
billing.

**What a refresh calls.** It collects only the products an Item was
initialized with (its `products` or `billed_products`), with one exception:
Investments the person consented to in Link (`consented_products`) at a bank
with an investment account. **Decision (owner, 2026-12-17):** a refresh then
adds them itself, as **Add investments** does (below), so a newly connected
brokerage has its value without a press; that first holdings read starts
Plaid's Investments billing. If it fails, the rest is still collected, the
run lists `investments` as skipped, and the next refresh tries again.
Liabilities are never added this way. A brokerage Link
(`{"product":"investments"}`) initializes Investments, so its refresh reads
holdings.

The manual routes refuse the same calls. `POST /items/:id/snapshot/investments`
or `/snapshot/liabilities`, and `/investment-transactions`, answer 409
`plaid-product-not-initialized` when the Item was not initialized with that
product, before any Plaid request. `/snapshot/auth` and `/snapshot/identity`
are guarded the same way, so a server that only asks consent for Auth or
Identity never starts their per-call fee from a read. Update mode (`POST /link` with an
`itemId`) re-authorizes. With a `product` from the server's allowlist it also
asks consent for that one product (`additional_consented_products`, and no
`products`); a product the server does not collect is refused with 400
`plaid-product-not-configured`.

**Adding Investments to an existing Item.** `GET /connections` gives each
connection `investments`: `collected` when the Item has the product, `can_add`
when it does not but one of its accounts is an investment account, otherwise
null (also null when the server does not collect Investments). Connections shows
**Add investments** for `can_add` (an Item whose consent covers Investments
does this by itself at its next refresh), and `POST /items/:id/investments`
does it:

1. One `/investments/holdings/get` call, after the person asks. Plaid adds
   the product, and starts its billing, on that first call. Its holdings are
   stored like any snapshot.
2. Under the Item lock, `/item/get` again, and the metadata is stored, so
   `products` lists Investments and the guard and the refresh accept it.
3. A refresh is queued, which reads activity and the rest.

All three run under one Item lock, including the check that the Item already
collects Investments, so two adds at once read holdings once. If the holdings
read fails for another reason (a timeout after Plaid answered,
`PRODUCT_NOT_READY`, a failed store), the route asks `/item/get`. If that lists
Investments, they are recorded and the answer is
`{ status: 'added', holdings: 'pending' }`: the refresh reads the holdings.
Otherwise the error stands and nothing is recorded.

The other routes keep refusing an Item without the product
(`plaid-product-not-initialized`), so nothing else starts the billing
(apart from a refresh adding consented Investments, above).
Failures answer 409 and change nothing:

- `plaid-consent-required` (Plaid's `ADDITIONAL_CONSENT_REQUIRED`): the Item
  was linked without consent for Investments. The row asks for it with
  **Allow investments**, which opens update mode with
  `product: 'investments'`. Once Link completes, the app calls add again.
- `plaid-product-not-supported` (`NO_INVESTMENT_ACCOUNTS`,
  `PRODUCTS_NOT_SUPPORTED`): the bank offers no investments here.

On Sandbox (2026-12-12, `ins_109508` and `ins_109511`, Items created with
Transactions only): `/investments/holdings/get` succeeded, after which the
Item listed Investments in `products` and `billed_products`, and an
update-mode Link token with `additional_consented_products` was accepted.
Sandbox does not enforce consent, so the consent branch is tested with
fixtures only.

**Migration for an existing `.env.plaid`.** A file made from the old example
sets `PLAID_OPTIONAL_PRODUCTS=investments,liabilities` explicitly, which keeps
the old behavior: both are billed from Item creation. To follow the new
default:

1. Set `PLAID_OPTIONAL_PRODUCTS=` (empty).
2. Add `PLAID_CONSENTED_PRODUCTS=investments,liabilities`, or leave it unset
   for the same default.
3. Restart the server.

A product listed as optional is left out of the default consent list. A product
listed both as optional and in an explicit `PLAID_CONSENTED_PRODUCTS` is a
configuration error. Items linked before the change keep what they were
initialized with. Emptying both lists does not stop billing for an Item
already initialized with Investments or Liabilities: the refresh stops reading
the product, but Plaid bills it until the Item is removed. `GET /plaid/status`
reports `consentedProducts` beside `optionalProducts`.
There are no checking-only account filters: account types/subtypes, currencies,
and nullable/unknown fields are preserved from Plaid.

`PLAID_COUNTRY_CODES` selects permitted countries. Availability still depends on
institution, country, account, consent, and your Plaid agreement.

**Banks that sign in on their own site (OAuth), such as Capital One:** leave
`PLAID_REDIRECT_URI` empty. Plaid says OAuth works on the web
[without one](https://plaid.com/docs/link/oauth/); it is for Link inside a phone
app. With it empty, Plaid is given no address of ours: the sign-in starts and
ends on Plaid's page, and the app learns the result by asking the server
(`POST /sessions/<id>/complete`). So no page of Big Money opens after the bank.
One that does is another copy of the app: check its address. Production access
to each bank is in the Plaid Dashboard, under US OAuth Institutions.

## Data Retrieval and Models

| Route                                             | Persisted data                                                            |
| ------------------------------------------------- | ------------------------------------------------------------------------- |
| `POST /items/:id/accounts`                        | Full account/balance snapshot (cached Plaid balances)                     |
| `POST /items/:id/transactions`                    | Incremental additions, modifications, removals, and cursor                |
| `POST /items/:id/snapshot/investments`            | Holdings and securities snapshot                                          |
| `POST /items/:id/investment-transactions`         | Investment activity for body `{startDate,endDate}` in `YYYY-MM-DD` format |
| `POST /items/:id/snapshot/liabilities`            | Credit, mortgage, and student loan detail                                 |
| `POST /items/:id/snapshot/auth`                   | Bank account/routing-number data, only if configured/consented            |
| `POST /items/:id/snapshot/identity`               | Account-owner identity data, only if configured/consented                 |
| `GET /items/:id/records/:kind?limit=100&offset=0` | Stored records (maximum page size 500)                                    |

Record kinds are `account`, `transaction`, `security`, `holding`,
`investment_account`, `investment_transaction`, `liability`, `auth`, and
`identity`.

- `activity_window` (one record, ID `covered`) holds the span of dates the
  investment activity reads cover, `{from, to, readAt}`, and
  `isBehindHoldings` when a holdings read has brought changes since; it is
  stored with them, so a failed activity read stays due. A read joins the
  span when they overlap or touch, and otherwise replaces it, because the
  dates between them were never read.
- `investment_account` holds every account a holdings read has covered (the
  response's `accounts`). It is added to and never replaced, so an account
  with no holding records is known to hold nothing, rather than not having
  been read, and an account a later read leaves out reads as empty.
- A holding's ID is `account:security`, with `:short` added for a short
  position (a negative quantity, or tax lots that are all short), so a long and
  a short position in one security are kept apart. A position Plaid repeats
  gets `:2`, `:3` and so on, so both are stored and the financial module
  rejects that account's holdings instead of keeping one of them.

TypeScript models use Plaid's full product schemas. Auth and Identity are
disabled by the default product allowlist; explicitly configure them before
using those endpoints. Plaid **Auth** means bank account verification; **Link**
handles bank login.

`plaid_items` stores encrypted credentials and metadata, environment, state,
transaction cursor, and a concurrency revision. `plaid_records` indexes Item,
record kind, provider record ID, and optional account ID, with encrypted typed
payloads. `plaid_link_sessions` tracks authentication handshakes;
`plaid_webhook_events` retains verified events durably. An event's id is the
hash of its body and its signed `iat`: Plaid's bodies carry no id or time, so a
later event can repeat an earlier body, and only a replay of the same signed
delivery is a duplicate.

Transactions commit the entire paginated batch and cursor together. Mutation
errors restart at the original cursor; failures leave persisted data unchanged.
Snapshots replace holdings, liabilities, Auth, or Identity records.

- Securities from holdings and activity reads are added and never replaced,
  because stored activity can name a security the holdings no longer list.
- Covered accounts are kept too. When Plaid says an Item has no investment
  accounts, its holdings are cleared and every covered account gets an empty
  snapshot.
- The holdings snapshot, that clear, and the investment-activity read each run
  the financial ingestion afterwards, as transaction sync does, and return its
  result. The refresh connector reports a failed ingestion after any of them
  as `INGESTION_FAILED`.

An investment activity read (`/investment-transactions`, or the refresh)
stores what Plaid returned for its dates. A stored record it left out counts
as removed only for recent dates: the last 30 days, from 2 days past the
read's start. There it is removed from this store, and the financial module
keeps it, flagged as missing (FINANCIAL_DATA.md, Portfolio). Older history
can age out of what an institution serves, and a record Plaid re-dates by a
day or two can fall just before the read, so absence there is not taken as
removal. A read ends no later than today; the dates past today are not read
or covered. Plaid Sandbox accepts a future `end_date`, so a UTC "today" ahead
of the institution's date is safe. The read takes an abort signal and commits
nothing once cancelled. Plaid pages by offset, so a list
that changes during the read could skip a record and make it look gone: the
read fails (`plaid-pagination-unstable`) and stores nothing unless every page
reported the same total and the read returned exactly that many records.

No amounts are rounded or converted into Actual
ledger units here. Plaid's amount signs and investment quantities differ from
Actual's cash ledger, so ledger projection/import is a separate next step.

Cached account balances do not imply a paid real-time Balance request. The
financial adapter reads `balances.current` from these cached records for opening
rows and the balance check (FINANCIAL_DATA.md, Bank balances and opening rows). All fetches
run when a route asks or as a background refresh job (see Refresh Connector).
Requesting or fetching additional products can initialize billable products.

An Item linked again for the same bank account gets new Item and account IDs.
The source adapter gives each account a fingerprint from the Item's
institution (Link's `itemGet` metadata) and the account's type, subtype and
mask, so the financial module can tell it is the same bank account and refuse
to import it twice ([FINANCIAL_DATA.md](FINANCIAL_DATA.md#replacing-a-source-w23-slice-4)).
The fingerprint is sealed with the account and never leaves the server.

## Webhooks and Security

`POST /plaid/webhook` is mounted before JSON parsing so verification hashes the
exact request bytes. It validates ES256 signature, Plaid's verification key,
five-minute JWT age, and body hash. It then persists the event, records the
Item's status (`attention_required` for `ERROR` and revocations, `expiring`
for `PENDING_EXPIRATION` and `PENDING_DISCONNECT`, `connected` again on
`LOGIN_REPAIRED`) and queues a refresh job; it does not perform provider fetches inline. To receive events,
set `PLAID_WEBHOOK_URL` to a publicly reachable HTTPS endpoint/tunnel. Local
manual retrieval works without exposing a webhook.

Access tokens, Link tokens, Item metadata, webhook payloads, and financial record
payloads use AES-256-GCM with per-value nonces and context binding. This is
server-side encryption at rest, separate from Actual's end-to-end budget encryption.
Identifiers, cursors, state, timestamps, and record indexes remain plaintext.
The server process can decrypt data. Back up SQLite and `.env.plaid` separately;
losing the encryption key makes these encrypted records unreadable. Key rotation
requires a future re-encryption migration; do not replace the key in place.

The new endpoints sanitize SDK failures rather than returning request configs
(which contain secrets). Do not turn on HTTP body/header logging for Plaid routes.

Account refreshes, transaction syncs, and Link completion also feed that Item's
stored records into the financial module, and their response carries an
`ingestion` field: `{status: "ok", ...}` with the Item's summary (accounts,
created, updated, unchanged, removed, ignored, rejected), or
`{status: "failed", source, reason}`. A failed ingestion does not fail the
request, because the Plaid data is already stored; running it again repeats the
ingestion safely. A repeated completion call on an already-complete session
runs ingestion again, which retries one that failed and otherwise reports
everything `unchanged`. Rejections list the source IDs of the records refused. See [FINANCIAL_DATA.md](FINANCIAL_DATA.md#source-adapters).

## Refresh Connector

`plaid/connector.ts` adapts an owner-scoped Plaid service to the
provider-neutral `Connector` contract (`src/connectors/`, architecture ledger
L009) that the `connectors.refresh` background job runs.

- **What a refresh collects:** accounts, then each of Transactions,
  Investments holdings, and Liabilities that the Item was initialized with
  (`products` or `billed_products` in its stored metadata) and the server has
  configured. A product the Item has but the server does not is reported as
  skipped. Auth and Identity are not refreshed.
- **Investment activity:** read after the other products, when holdings
  were collected (not when they were skipped), once a day (20 hours since the
  last daily read), and in the same job whenever the holdings changed since:
  a quantity (cash is one), a price or its date, a cost, or a closing date.
  Day change and money added are unknown until activity is read after the
  holdings (FINANCIAL_DATA.md). Plaid updates a broker one to four times a day,
  so this adds a few calls and no cost: Investments Transactions is a monthly
  subscription per Item, not a fee per call. A read through the manual route does not count
  as the daily read. Not due is reported as skipped `not_due`.
  - The daily decision is made inside the Item's lock, so two refreshes make
    one read.
  - A failed activity read is skipped as `failed`, and the read stays due for
    the next scheduled refresh, even if the holdings no longer change. This covers rate limits, Plaid outages,
    refused requests and pages that shifted. Retrying the job would repeat
    every other product's reads.
  - Only a cancelled run, or an error the person must repair (sign in
    again), fails the run, and only after the other products are collected.
  - The read runs to today from 30 days back, or from where the covered span
    ends if that is earlier, so the span stays one window. It never starts
    past Plaid's two years.
  - `PRODUCT_NOT_READY` is reported as skipped `not_ready`, and the next run
    reads it.
  - Loading the full history is an explicit backfill: "Load history" (next
    item).
- **History load (`plaid.activity-backfill` job):**
  - `POST /plaid/items/:id/history` queues it, or joins the one queued or
    running. It is refused (409 `plaid-product-not-initialized`) for an Item
    without investments, and returns 404 for another profile's Item.
  - The job reads older activity newest first, 180 days at a time, from the
    day before the covered window back to today−730. Each chunk commits and
    joins the window, so the window is the job's progress: a retry or a later
    load resumes where the last one stopped.
  - A load is not the daily read: `readAt` stays, so the refresh still reads
    the last month that day. It removes and flags nothing older than the
    trailing month, as for any read.
  - Errors go through the connector's `classify`. `PRODUCT_NOT_READY` and
    outages retry with backoff (8 attempts, 1 to 30 minutes). A sign-in
    error, or an Item that lost investments, stops it.
  - Removing the Item cancels a queued or running load.
  - `GET /plaid/connections` gives each Item `history`:
    `{from, to, target, state, reason}`, where `state` is `incomplete`,
    `loading`, `complete` or `failed`. It is null without investments.
  - `reason` says why a `failed` load stopped, and is null otherwise. It is
    only a connector action, checked against that fixed set:
    - a sign-in or unsupported error gives its own action (`reauthorize`,
      `reconnect`, `unsupported`, `configuration`);
    - retries that ran out (an outage, `PRODUCT_NOT_READY` that never
      cleared) give `wait`, as a refresh's health does;
    - a stop of our own gives null: a bad payload, or the guard that
      stops a load whose window is no longer moving (ten chunks without
      reaching the target). Nothing the person could set would fix either,
      so the row says only that loading stopped, and Load history can try
      again.
      The job's code and message, and Plaid's own text, stay on the server.
  - A load that found the login expired or the Item gone, after the
    refresh's last success, sets the connection's health to `action_needed`
    with that action. Connections then shows Reconnect and hides
    Load history. Once a later refresh succeeds, the sign-in reason is
    dropped.
  - Connections shows "Investment activity since <month>", with
    **Load history** while it is incomplete or failed. A failed load says
    why, for example "Loading investment history stopped. Sign in to this
    bank again, then load history."
  - The button is hidden while the bank needs the person to sign in again,
    and when the server runs no background jobs.
  - The screen polls while a load runs. After 10 minutes it keeps checking,
    once a minute, while a load is still running.
- **Idempotency:** each step commits through the existing revision-checked
  store, and ingestion reads every stored record, so a rerun after a crash
  or a lost lease adds nothing twice. A failed ingestion does not stop the
  remaining products; the run then fails as retryable `INGESTION_FAILED`.
- **Cancellation:** the job's signal goes to every Plaid request and is
  checked between transaction pages and before each commit, so a cancelled
  or timed-out run stops promptly and stores nothing from its last step.
- **One product unavailable:** when Plaid answers a product with
  `PRODUCTS_NOT_SUPPORTED`, `NO_INVESTMENT_ACCOUNTS`,
  `NO_INVESTMENT_AUTH_ACCOUNTS`, or `NO_LIABILITY_ACCOUNTS`, that product is
  reported as skipped (`not_supported`) and the rest are still collected.
  Stored holdings or liabilities for that product are cleared, so they are
  not read as current; stored transactions are kept.
- **Errors:** Plaid codes map to an action. Sign-in and consent problems
  (`ITEM_LOGIN_REQUIRED`, `USER_PERMISSION_REVOKED`,
  `ADDITIONAL_CONSENT_REQUIRED`, …) are `reauthorize`, as is an Item whose
  metadata lacks its products (an interrupted Link completion); a removed
  Item or token is `reconnect`; unsupported institutions, Items or MFA, and
  a transaction history past 1,000 pages are `unsupported`; stored data that
  does not open with the server's key is `configuration`;
  key and product setup errors, and any `INVALID_REQUEST` or `INVALID_INPUT`
  error type, are `configuration`. These stop without retrying. Outages,
  `PRODUCT_NOT_READY`, Plaid server errors, and codes not in the table are
  retried, and the `RATE_LIMIT_EXCEEDED` error type waits a minute. Only the
  code is kept, never Plaid's message; the full error goes to the
  `actual-sensitive:connectors` debug channel.
- **When it runs:** with Plaid configured, the server registers the job at
  start. Every Item is refreshed every six hours: the schedule is created at
  Link completion (which queues a refresh at once, and runs one again after a
  refresh that was already running, as after re-authorization) and again at
  every start, and removed with the Item. A newly received webhook that brings
  data queues a refresh (`TRANSACTIONS` `SYNC_UPDATES_AVAILABLE`, `HOLDINGS`
  and `LIABILITIES` `DEFAULT_UPDATE`, `ITEM` `LOGIN_REPAIRED`); a refresh
  already running runs once more after. A replay of the same signed
  delivery queues nothing; a later event with the same body queues again.
  The legacy Transactions codes Plaid sends beside `SYNC_UPDATES_AVAILABLE`
  queue nothing, and `NEW_ACCOUNTS_AVAILABLE` needs update-mode Link, not a
  refresh. Removing an Item first cancels its queued or running refresh
  (which would hold the Item lock removal waits on), and unschedules it once
  removal succeeded. At start, the refreshes (schedules and queued jobs) of
  Items from the other Plaid environment (after a switch between Sandbox and
  Production) and of Items no longer stored are stopped. Webhooks need
  `PLAID_WEBHOOK_URL`; without it only the schedule runs. Schedules, webhooks and the existing
  routes share one Item lock and one job key, so they never collect the
  same Item twice at once.
- **Stored data that does not open:** a value sealed under another key,
  moved to another record, or altered fails as `Invalid Plaid ciphertext`,
  which refresh reports as `PLAID_DECRYPT_FAILED` (`configuration`) without
  retrying. Disconnect keeps such an Item and answers 409
  `plaid-token-unreadable`, since the right key brings it back; only a token
  that opens but is not a token is removed without Plaid.

## Connections Screen

Settings → Connections (`/connections`, `/settings/connections`, and the
phone Connections page) is the only place accounts are connected: Plaid is the
only provider (decision of 2026-12-14). It shows DESIGN.md's Source Health
component with a "Connect an account" button, which opens Plaid Link and is the
primary one unless a connection waits to be added (below). Old `/bank-sync` and `/settings/bank-sync` addresses redirect there,
keeping their query.

- **No Plaid keys:** when the server answers `plaid-not-configured`, the page
  says the server owner must add Plaid keys and links to this guide; it offers
  no other provider. `budget-not-synced` says the budget is not on the server
  yet, and the other unavailable answers ask the person to sign in again.
- **Secondary:** "Add an account by hand" opens the local-account form; bank
  files (OFX, QFX, QIF, CSV) are imported from that account's page.
- **Not offered:** Actual's GoCardless, SimpleFIN, Pluggy.ai, Enable Banking
  and Akahu providers, and the per-account "Link account" menu item.
  "Unlink account" stays only for an account a budget still has on one of
  those providers (account menu on desktop and phone, and the titlebar
  warning of a failed update), so it can become a plain account. Their server
  and loot-core code is kept but unreachable from the UI. The account
  header's "Refresh" button shows only for accounts mapped from Plaid and
  runs `financial-sync` alone.
- **Automatic updates:** once an account is mapped, Connections shows the
  interval setting (`bank-sync-interval`). While the app is open it runs the
  same `financial-sync` on that interval, so the budget takes in what the
  server's jobs collected from Plaid without a click.

- **List:** `GET /plaid/connections` returns, for the request's profile and
  the current environment and in the order they were connected, each Item's
  institution (`institution_id` and `institution_name` from its stored
  metadata, nothing else), how often the server refreshes it
  (`refreshEveryMs`, null without background jobs), and its health. Health
  (`src/connectors/health.ts`) is computed, not stored: it reads the refresh
  job's status for the Item's key, the Item's webhook status and its
  `consent_expiration_time`. States are `pending` (never collected),
  `healthy`, `refreshing` (running, or queued after a success), `retrying` (a
  retryable failure waiting for its next attempt), `stale` (healthy, but the
  last success is older than two refresh intervals, so the schedule is not
  running) and `action_needed` (stopped; the action says what fixes it). An
  `ITEM` `ERROR` or revocation webhook, or a consent expiry in the past,
  makes it `action_needed` with `reauthorize`. A consent expiry within seven
  days, or a `PENDING_EXPIRATION` / `PENDING_DISCONNECT` webhook, keeps the
  refresh's state and adds `reauthorize_soon` (the login still works).
  `ITEM_NOT_FOUND` and `INVALID_ACCESS_TOKEN` failures give `reconnect`. The
  screen words each state itself; the server's message is not shown. Items
  marked by a `PENDING_EXPIRATION` webhook before this change keep
  `attention_required` and read "login expired" until they are reconnected
  or `LOGIN_REPAIRED` arrives; no migration rewrites them.
- **Refresh now:** `POST /plaid/items/:id/refresh` queues the same
  `connectors.refresh` job the schedule runs, or joins the one queued or
  running (`{ jobId, joined }`). Another profile's Item is 404; without
  background jobs it is 503 `jobs-not-running`. The screen offers it only
  when the server refreshes in the background and the bank does not need a
  sign-in.
- **Connect and Reconnect:** Hosted Link opens in a new tab (decided by the
  user, 2026-12-08). On the web the tab is opened, blank and without an
  opener, inside the click, then pointed at the session's URL, so popup
  blockers allow it; the desktop app opens the system browser. If no tab
  opened, the banner says so and offers "Open bank sign-in", which opens it
  without an opener too. Reconnect uses
  update mode for `reauthorize` and `reauthorize_soon`, which Plaid documents
  for login, expiry and revocation problems. Update mode needs a working
  access token: for `reconnect`, and when `POST /plaid/link` with an Item
  answers 409 `plaid-item-needs-new-link` (Plaid answered `ITEM_NOT_FOUND` or
  `INVALID_ACCESS_TOKEN`), the app starts a new connection instead and
  removes the dead Item only after the new one completes. Its accounts are
  new to the budget, so their mapping is set again.
- **Accounts:** each connection row has an "Accounts" disclosure listing the
  bank accounts it brought, and opens it by itself when a connection
  completes on the page. Each bank account goes to a budget account, a new
  one ("New account: <name>", starting at 0), or nowhere ("Don't import"),
  from a start date. A new mapping starts 90 days back; importing everything
  needs the "All history" box ticked, and an empty or half-typed date maps
  nothing ("Choose a start date, or tick All history."). Changing the date of
  a mapped account takes an explicit "Import from <date>" or "Import all
  history". New investment and loan accounts are created off budget. Several may go to the same budget account.
  Moving one to another budget account unmaps it first; rows already
  imported stay where they are; those from the new start date follow the
  bank again there, and removals made while it was unmapped never delete
  them (see FINANCIAL_DATA.md, mapping again). Only transactions not imported
  before go to the new account. If the second step fails, the previous mapping is restored.
- **Added by itself** (L055): an account nobody decided about joins the
  budget without a press, on opening the budget, on a bank sync, or when its
  connection brings it (see FINANCIAL_DATA.md, adding an account by itself).
  A notification says what was added, with "Take it back", which removes the
  new budget account and keeps the bank account out.
- **Add to budget** (L055): the accounts that are not added by themselves and
  go nowhere in this budget are named on the connection's row, with one press
  that adds them all. One kept out on purpose is not named.
  - It makes a budget account for each, as "New account" does, from 90 days
    back, and runs `financial-sync` at once. One refused account does not stop
    the others: the row lists what was added, with how many transactions, and
    what was not, with the reason.
  - It leaves out a bank account linked again (`looksLike`), whose note is in
    the Accounts list, and one the last refresh left out.
  - It asks first when the budget has an open account that no bank account
    fills, or one whose bank account this may be linked again from
    (`maybeSameAs`): choose the account in the Accounts list, or add it as new.
  - While another bank sync runs it waits, for up to two minutes, and then says
    the transactions come with the next refresh.
  - A bank just connected may send its transactions seconds later, so the app
    looks again after 15, 45 and 120 seconds, also when the page is left, and
    stops when the budget is closed.
  - It is the page's primary button, in place of "Connect an account", on the
    first connection with nothing in this budget. Elsewhere it is Normal, since
    an account left out beside others may be left out on purpose.
- **The wait:** the app asks the server to complete the session every 3
  seconds until the session's expiration, and at once when the page becomes
  visible again (back from the bank, on a phone), through `plaid-link-pending`. A
  failed request or a Plaid failure doubles the wait (up to a minute) and
  stops after five in a row. A session that ended (`unauthorized`,
  `token-expired`) stops asking. Both keep the stored wait, so the next visit
  after signing in tries again. `plaid-link-exited` (every attempt ended by
  leaving Link), an expired session and anything else forget it. The wait is
  stored in local storage under its scope: the server, the signed-in account
  and the budget (`bank-connection-link-scope`). Another person on the same
  browser never sees or finishes it. Signing out from the menu or leaving the
  server clears all of them, and an account signing in clears every other
  account's. An expired session keeps them, so a sign-in finished at the bank
  completes once the same person signs in again. The server is the
  boundary: a session completes only for the profile that started it. "Stop
  waiting" forgets it. Completion schedules and queues the refresh as before.
  The link token never reaches the screen.
- **Disconnect:** asks first, then `DELETE /plaid/items/:id`. An Item Plaid
  no longer has (`ITEM_NOT_FOUND`, `INVALID_ACCESS_TOKEN` from
  `/item/remove`) is still removed here; any other Plaid failure keeps it. An
  Item whose stored token opens but is not a token is removed here without
  calling Plaid, and its refresh schedule stops; it stays active (and billed)
  at Plaid, since nothing can revoke it without the token. A token that does
  not open at all is kept and Disconnect answers 409
  `plaid-token-unreadable`: that is what a wrong or rotated
  `PLAID_ENCRYPTION_KEY` looks like, and the right key brings the data back
  (see "Stored data that does not open").
- **Row status:** `ok · 4m` in Inflow when healthy; `! login expired` (or the
  action's own words) in Outflow with the last success when it needs the
  user; `! login expires soon` and `! stale · 14h` in Bullion. Reconnect is on
  the row whenever signing in again is the fix. Ages and the refresh interval
  are translated and come from the server's own interval. Failed actions and
  loads are explained in words, never as a reason code. The list polls while
  something is moving, for at most ten minutes after the last thing the
  person did.
- **Each account's last collection** (the opened Accounts list):
  - Each account shows `updated 4m ago` in the figure font: when this
    connection's accounts read last returned it. A transactions, holdings
    or history read does not move it.
  - An account this connection's latest refresh left out (Plaid stopped
    returning it) shows `! not in the last refresh · last seen 3d ago` in
    Bullion. The row's Accounts summary adds `· 1 not in the last refresh`,
    so it shows while the list is closed.
  - An account that comes through two connections shows each connection's
    own state under that connection.
  - An account no batch has carried since this was recorded shows no line,
    unless it is known to be left out: then `! not in the last refresh`
    with no date (see the backfill in FINANCIAL_DATA.md).
  - The data is `collections` on `/financial/accounts`
    (FINANCIAL_DATA.md, "When each account was last collected").

## Scope and Next Steps

This is a foundation for the primary account-based financial data products,
not a claim that all Plaid products are already implemented. Payments, Transfer,
Signal, Assets reports, Income, Statements, Identity Verification, Monitor,
and other product families have distinct workflows, consent, and entitlements.
They should add their own models and operations through the existing authenticated
module rather than forcing their data into budget transactions.

Still needed: a real (non-Sandbox) connection the user authorizes,
unsupported investment accounts (W1.2 PR 4), further product consent flows, and product-specific integrations.

Validation commands:

```sh
node .yarn/releases/yarn-4.17.1.cjs workspace @actual-app/sync-server test src/plaid/plaid.test.ts
node .yarn/releases/yarn-4.17.1.cjs typecheck
```

Primary references: [Link products](https://plaid.com/docs/link/initializing-products/),
[Hosted Link](https://plaid.com/docs/link/hosted-link/),
[Item lifecycle](https://plaid.com/docs/api/items/),
[accounts](https://plaid.com/docs/api/accounts/),
[transaction sync](https://plaid.com/docs/api/products/transactions/),
[investments](https://plaid.com/docs/api/products/investments/),
[liabilities](https://plaid.com/docs/api/products/liabilities/),
[webhook verification](https://plaid.com/docs/api/webhooks/webhook-verification/).
