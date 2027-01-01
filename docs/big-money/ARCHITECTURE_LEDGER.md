# Big Money Architecture Ledger

This ledger records how Big Money is built, why its boundaries exist, and what
remains incomplete. Initial entries were recorded on 2026-11-12. This ledger was reconciled with
main on 2026-11-13 for W2 publication. Implementation evidence is branch-specific
until merged.

## Current system map

| Boundary                            | Responsibility                                                                                          | Detailed reference                                                     |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Actual engine and clients           | Local budget ledger, budgeting, UI, and synchronization inherited from Actual                           | [Agent package guide](../../AGENTS.md#architecture--package-structure) |
| Plaid module in the sync server     | Authenticated connection lifecycle, provider requests, encrypted provider records, webhook verification | [Plaid infrastructure](PLAID.md)                                       |
| Financial module in the sync server | Connector-neutral accounts, transaction observations, durable ingestion, and pure ledger projection     | [Financial data contract](FINANCIAL_DATA.md)                           |
| Job framework in the sync server    | Persisted scheduled and on-demand background jobs with leases, retries, owner scoping, and health       | [Background jobs](JOBS.md)                                             |
| Profiles in the sync server         | Financial profiles and membership: the owner of bank connections, financial records and budget links    | [Profiles and ownership](PROFILES.md)                                  |
| Alerts in the sync server           | Alert sources evaluated as jobs, the profile's alerts and each member's read state, the inbox routes    | [Alerts](ALERTS.md)                                                    |
| Model layer in the sync server      | Named AI tasks, what each provider may be sent, a profile's AI settings and key, limits and usage       | [The model layer](INFERENCE.md)                                        |
| Future product work                 | Additional connectors, categorization, subscriptions, portfolios, profiles, and redesign                | [Workstreams and acceptance criteria](ROADMAP.md)                      |

The server's provider and canonical financial stores are separate from Actual's
budget ledger. The current financial module returns a projection; applying it to
the client ledger still needs an integration coordinator.

## Recorded architecture

### L001 — Preserve the local-first Actual foundation

**Status:** Implemented foundation; product extensions are in progress.

Big Money forks stable Actual v26.11.0 to retain its budgeting engine, local
storage, and synchronization while developing its own interface and financial
features. The starting point is commit
`1766241e3f4b3c578e424c4fa15f1eb83c0da17d` (tag `big-money-base-v26.11.0`).
Keeping that foundation avoids rebuilding ledger and sync behavior, but new work
must respect the existing client/server boundaries and account for upstream
compatibility. Visual redesign remains a separate roadmap workstream.

### L002 — Run provider integrations through the local sync server

**Status:** Plaid infrastructure implemented; live connectivity unverified.

Plaid uses the server's authenticated sessions and SQLite storage. Since
2026-12-07 (L008) Plaid Items belong to a user, not to a budget file, and the
`/plaid` routes need a session but no active budget. Hosted Link supplies initial consent without requiring new
client UI. Provider tokens and payloads use authenticated encryption with a
server-held key; the server can decrypt them, so this storage is not end-to-end
encrypted. Plaid requests leave the local machine for Plaid's external service.

This keeps credentials outside browser code and shares connection infrastructure
across supported products. Product access still depends on configuration,
consent, and provider availability. Initial operation assumes one server process;
automated refresh jobs and broader deployment coordination remain future work.
See [PLAID.md](PLAID.md) for supported flows and limitations. Implementation:
[e0a19afb2](https://github.com/zchhuang/big-money/commit/e0a19afb2ef69fd60b42a0efe3aee243355742d5).

### L003 — Separate source observations, canonical records, and ledger output

**Status:** W2.1 implemented; the app applies the ledger plan (slice 4, see
L005). Cross-source matching and reconciliation remain open.

Connectors normalize into a shared financial model rather than writing directly
to Actual transactions. Durable source identities and observations preserve
provenance and replay behavior; mappings associate canonical accounts and
transactions with Actual IDs. Money uses exact integer minor units with explicit
currency and scale. Conversion to Actual's amount representation must be exact.

This boundary lets bank, card, and wallet ingestion share financial rules while
retaining provider evidence. It adds a separate store and mapping lifecycle that
must be maintained. Projection excludes records that cannot safely enter the
ledger (unverified, unmapped, and incompatible amounts) and marks pending ones.
It preserves user-owned categorization fields. Since 2026-12-06 an authenticated
`/financial` API lists accounts and maps them to Actual accounts with an import
start date, serves the ledger plan (`/plan`), and records what the app wrote
(`/acknowledge`); loot-core is its only caller. The plan type is a shared
contract in `loot-core/src/types/models/ledger-plan.ts`.
It reuses the Plaid encryption key, so it exists only when Plaid is configured.
Since 2026-12-07 (L008) the financial store is keyed by user; a financial
account maps to one Actual account in one budget (`actualFileId`), and each
budget's plan covers the accounts mapped to it plus unmapped ones.

Sources enter through one `SourceAdapter` interface and one ingestion job
(2026-12-06). An adapter lives beside its connector and only normalizes;
`financial/` owns account registration, change detection, versions, removals,
and the atomic scope of each batch, and holds no provider knowledge. Plaid is
the first adapter. The Plaid service runs it for the affected Item after every
account refresh, transaction sync, and Link completion, so `plaid/` depends on
`financial/` and never the reverse. See
[FINANCIAL_DATA.md](FINANCIAL_DATA.md) for the contract and test evidence.
Implementation:
[dde7015ed](https://github.com/zchhuang/big-money/commit/dde7015edf18dc959cf8f0ebf97168780e634e53).

### L004 — Separate module responsibilities within each feature

**Status:** Adopted convention; financial module refactored to demonstrate it.

Models define contracts, repositories own scoped persistence, services own
business decisions and orchestration, and projections perform pure conversion.
Transport owns authentication/authorization and HTTP concerns. Composition keeps
the public interface small; a module adds only the layers its behavior needs.

This makes business rules usable and testable independently of HTTP and SQL while
keeping atomicity and authorization explicit. The financial module retains its
existing `createFinancialStore` interface through a small composition wrapper.
The authoritative rules are in
[AGENTS.md](../../AGENTS.md#module-responsibilities), with enforcement in
[review guidance](../../CODE_REVIEW_GUIDELINES.md#module-responsibilities) and the
[commit skill](../../.agents/skills/committing-actual-changes/SKILL.md).
Implementation:
[80aabb531](https://github.com/zchhuang/big-money/commit/80aabb5313ea16df01178c56dc582c557ae819f8).

### L005 — Mark bank-pending transactions in the budget's existing `pending` column

**Status:** Implemented (slice 4): marker, pure sync decision, crash-safe
applier, `financial-sync` handler, Bank Sync for mapped accounts, and the
pending clock in the transaction list. Exercised end to end against a local
server with fixture bank data; not yet against Plaid Sandbox.

Decided 2026-12-06: pending transactions appear in the budget, marked by a
dedicated marker rather than Actual's `cleared` flag, so hand-entered uncleared
transactions are never mistaken for bank-pending ones and pending rows can be
found and cleaned up as a group. The marker is the `transactions.pending` column,
present in every budget since migration `1582384163573` and previously unused,
now exposed in the query schema. Reusing it avoids a migration and keeps
cross-version sync additive; the cost is that upstream Actual could start using
the column with a different meaning, which a merge would need to catch.

The ledger coordinator runs in the app for now (kept open for a CLI or server
runner later). Its decision logic is a pure function so any runner can reuse it.
On disagreement the user owns category, payee, and notes; the bank owns amount,
date, and pending status; reconciled rows are never changed by a sync. Writes
precede the acknowledgement, and removals are listed by imported ID until their
removal is acknowledged, so an interrupted sync never duplicates or loses a row.
See [FINANCIAL_DATA.md](FINANCIAL_DATA.md#ledger-coordinator).

### L006 — Keep the desktop data folder across the rebrand

**Status:** Implemented (2026-12-06, PR 7).

**Since 2026-12-15 the folder has a fixed name.** The app is called Big Money
again, and its data folder stays `Know Thy Wealth` (`userDataDir` in
`legacy-data-dir.ts`), set before anything reads it, so the new name moves
nothing.

The desktop app's `productName` became "Know Thy Wealth", and Electron named
the per-user data folder after it. That folder holds `global-store.json`
(settings, a custom budget folder, sync-server config) and the embedded sync
server's `server-files/` and `user-files/`. On the first launch after the
rename, if the old `Actual` folder exists and the new one holds neither
`global-store.json` nor the `.copied-from-actual` marker, the app copies the old
folder into the new one before Electron is ready. The test is on contents, not
on the folder existing, because Electron may create the folder early. Fresh
installs start empty.

Copying rather than sharing is deliberate. Upstream Actual still uses the
`Actual` folder, and this fork's sync-server migrations (Plaid, financial data)
recorded there would stop upstream's embedded server, or a downgrade, from
starting. The cost is that changes made in one app after the copy do not reach
the other. A symlinked `Actual` folder is copied from its target, so the link
is not carried over, and Chromium's caches are skipped. The copy goes to a
temporary folder first and the marker is written last, so a copy cut short by a
crash is redone on the next launch. A copy that fails with an error (no disk
space, a locked file) leaves a `.copy-from-actual-failed` marker, shows the user
an error once the app is ready, and is retried on the next launch. That marker
is also written before merging into an existing folder, so a crash during the
merge is retried too. On a merge the old app's files win, and every file they
replace is first copied to a `.replaced-by-actual-copy-<time>` folder inside
the new one, so settings written after a failed copy are kept. Each merge
attempt makes its own backup, holding only files that differ from the old
app's copy, so retries do not pile up backups of the old app's own files but
data written between two attempts is still kept. A backup is built in a
`.partial` folder and renamed into place only when complete, so a crash leaves
only a `.partial` folder, never one that looks finished. The merge starts only
after the rename, so a `.partial` folder holds nothing the merge replaced;
every launch removes one whose name shows it started over an hour ago. A
younger one is kept, in case another launch is still writing it, though
launches at the same moment can still disturb each other through the shared
`.copying` folder. Files are compared in chunks, so
a large budget file is never read whole. The finished marker is written before the failed one
is removed. The old folder is never changed. Two
instances started at once on that first launch can race over the temporary
folder, since the app takes no single-instance lock. Windows Store installs changed
package identity and keep their data in a separate container the copy cannot
reach. Budgets in the default documents folder are unaffected: `loot-core` still
names it `Actual`. Source: `packages/desktop-electron/legacy-data-dir.ts`.

### L007 — Run background jobs in the sync server, persisted in SQLite

**Status:** Framework implemented (2026-12-08, W8.1). Its first job type is
the connector refresh (W1, L009), registered when Plaid is configured.

The user chose an in-process scheduler over a library with its own database
(BullMQ with Redis, pg-boss with Postgres) and over a separate worker process.
Jobs, runs, and schedules are rows in `account.sqlite`, beside the data they
act on, so one backup covers both and the desktop app's built-in server runs
jobs the same way. No maintained Node job library stores its queue in SQLite. Cron
expressions are evaluated by `croner` (the user needs them; no dependencies of
its own), which only computes times: our worker does the scheduling.

Workers claim jobs with leases taken in `IMMEDIATE` transactions, and a partial
unique index allows one live job per type, owner, and key. Because locking is
in the database, a second server process or a dedicated worker process can
share the queue later without a rewrite. The costs: we maintain the scheduler,
a CPU-heavy handler slows the web server, and a worker frozen past its lease
can overlap with the one that recovered its job, so handlers must be
idempotent.

Every job carries an owner (`profile`, `file`, `user`, or `system`) fixed at
enqueue; handlers scope their stores to it, and every read takes it. Jobs on
bank or financial data use the `profile` kind (agreed with W6). Before each
attempt, and before a schedule queues a job, the framework runs the owner
kind's registered check (W6's `profiles.isActive`) and fails closed: an
inactive owner's jobs fail without running and its schedules queue nothing.
Owners have no foreign key, so deleting an owner must call `cancelOwner`. With no job
type registered the server starts no timers and behaves as stock Actual.
Stored errors are a code, an action, and a message the handler wrote; other
error text is never stored or logged outside the sensitive debug channel.
`/health` reports aggregates only. See [JOBS.md](JOBS.md).

### L008 — Per-user accounts own budgets and bank data

**Status:** Implemented on `user-accounts` (2026-12-07); see
[USER_ACCOUNTS.md](USER_ACCOUNTS.md).

The server has its own accounts: email and an argon2id password in
`user_credentials`, managed by `sync-server/src/auth/`. Actual's shared server
password, header and OpenID sign-in, `/admin` and `/openid` are off. Sessions
store only a SHA-256 hash of a random token and expire after 30 days, renewing
on use. A budget file is reachable by its owner (or an inherited `user_access`
row); the admin role no longer bypasses that. Plaid Items, link sessions and
every `financial_*` table are keyed by `user_id`, and their ciphertexts are
sealed under user contexts. A migration moves existing rows to the owner of
their budget and re-seals them, and fails without changing anything if the
encryption key is missing or a budget has no owner.

On the client, the server is the page origin on the web and fixed at build time
in the desktop app, and the app opens on Log in or Sign up. Local budget copies
are tagged with the signed-in account (`accountUserId` in `metadata.json`),
listed only to it, and refuse to open for another account. There is no
budgeting without a server (self-hosted PR 1): nobody is signed in until the
app knows its server. The backend points at that server as it starts, before
any handler runs (`initApp`); a session issued by another server is dropped,
never sent.

A server that uses or once used OpenID refuses sign-up (`needs-operator`)
instead of letting the first stranger become its admin. Only an active shared
password with no OpenID row can be claimed: stock Actual keeps the password row,
inactive, after OpenID is enabled.

Sign-up is first account, then invites (user decision, 2026-12-08). The first
sign-up claims the server and becomes the owner (`ADMIN`); after that,
`/account/signup` needs a single-use, expiring invite, checked before the email
or password. The `invites` table keeps only a SHA-256 hash of each invite
token. The owner creates invites in the app or with `POST /account/invites`, and
the operator with the `create-invite` script. An invite counts only while its
creator is an enabled admin, and `revoke-invites` ends all unused ones. So a stranger who can reach the
server cannot get a session, and with it cannot reach `/plaid` or `/financial`,
which spend the server's Plaid usage.

The cost: Actual's sharing, user directory and OpenID are gone; an account is
one person; and hiding a local copy is not encryption. Passwords are reset only
by the server command `reset-user-password`. Since W6.1 slice 2 the secrets of
Actual's other bank-sync providers belong to each person's financial profile,
and since slice 2b anyone signed in sets up their own in the app (L010).

### L009 — Collect every source through one provider-neutral connector contract

**Status:** Contract, Plaid connector, and refresh job definition implemented
(2026-12-08, W1.1, PR 1a, #16). Registered with the server in PR 1b when
Plaid is configured (`src/background-jobs.ts`): the connector's scope is the
profile id of the job's `{kind: 'profile'}` owner (L010), with no
profile-to-user mapping, as decided with W6. Each Plaid Item gets a refresh
every six hours, scheduled at Link completion and again at every start;
Link completion also queues one at once (running again after one already
running); removing the Item cancels a queued or running one, then
unschedules it; a newly received webhook that brings data queues one; and
startup stops the refreshes of the other Plaid environment's Items and of
Items no longer stored, using the job framework's `listSchedules(type)`.
`startBackgroundJobs` in `src/background-jobs.ts` is the one startup entry,
so no job type runs without its owner check.

Connection health is computed, not stored (PR 2, 2026-12-09):
`src/connectors/health.ts` turns the refresh job's `status()` for a
connection's key, plus what the provider reported outside a refresh (a
Plaid webhook's `attention_required`), into one state and action. The
earlier plan for a `connection_health` table is dropped while the job
framework holds every field the screen shows; per-account freshness (PR 3a)
is the first thing it lacks. The routes stay on `/plaid`
(`GET /connections`, `POST /items/:id/refresh`) until a second provider
exists; the health view and the app's `BankConnectionEntity` are already
provider-neutral.

`src/connectors/` defines a `Connector` (`collect(connectionId, signal)` and
`classify(error)`) and the `connectors.refresh` job (L007) that runs one. The
job knows no provider: it refuses owners that are not profiles, asks a
resolver for the connector bound to that profile's stores, and turns the
connector's `ConnectorFailure` (`code`, `action`, `retryable`) into a
`PermanentJobError` or `RetryableJobError` with a message we wrote. Actions
are `wait`, `reauthorize`, `reauthorize_soon`, `reconnect`, `fix_input`,
`unsupported`, `configuration`, and `user_input`, so a Gmail or file source
reports failures the same way as Plaid. One key per connection
(`<provider>:<connectionId>`) is shared by schedules, webhooks, and on-demand
refreshes, so they coalesce.

A connector's `collect` is idempotent and resolves only when what it stored
was also ingested. The Plaid connector collects the products the Item was
initialized with (an investments-only Item never calls Transactions), keeps
collecting after a failed ingestion so provider data is not lost, and then
fails as `INGESTION_FAILED`, retryable; the retry ingests everything stored.
Rejected: keying health and refresh by Plaid Item (did not generalize), and
connector-owned retries or locks (the job framework owns them).

### L010 — Financial profiles own bank data; budgets keep their own links

**Status:** Implemented on `claude/w6-profile-ownership` (2026-12-08); see
[PROFILES.md](PROFILES.md).

A financial profile, not a person or a budget, owns Plaid Items, link
sessions, and every canonical financial record. People reach a profile through
`profile_members(profile_id, user_id, role)`; W6.1 gives each person one
personal profile (`profiles.personal_user_id` is unique), created at sign-up
and on first use. A budget belongs to its owner's personal profile, a rule kept
in one place (`profileHoldsBudget`). Each budget keeps its own links to the
profile's records: `financial_account_links` (Actual account, import start
date) and `financial_transaction_links` (budget row, acknowledged removal), so
one bank account can feed several budgets without one budget seeing or writing
another's rows (user decision, 2026-12-08).

Requests resolve the profile with `requireProfileMiddleware` (personal by
default, `X-Actual-Profile-Id` for another the person is an enabled member of)
and `/financial` also requires its budget to be the profile's
(`requireProfileBudgetMiddleware`). Repositories put `profile_id` in every
statement, and ciphertext contexts name the profile. Jobs carry
`{ kind: 'profile', id }` (L007), and the job framework runs `profiles.isActive`
before every attempt. Deleting a person deletes their profile's data by foreign
key and cancels its jobs.

Migration `1796976000000-profiles` moves user-keyed data (L008) to personal
profiles in one transaction, re-sealing every value, and turns each mapped
account into a link for its budget.

The cost: a second ciphertext migration, and a rollback that works only on an
empty store. Rejected: keeping `user_id` as the owner (no path to households)
and one budget per account (the user wants an account in several budgets).
Slice 2 (2026-12-08): the secrets of Actual's other bank-sync connectors are
per profile (`profile_secrets`, sealed with the server key, so those
connectors now need `PLAID_ENCRYPTION_KEY`); old server-wide and per-budget
secrets move to their owners' profiles. Connector code far below its router
finds the profile in a request scope set by `requireProfileMiddleware`, and
fails without one. Slice 2b (2026-12-09): the app offers that setup to
everyone signed in, with no per-budget choice; SimpleFIN and Pluggy status
answer `source: 'profile'`. Still to build: households and sharing (W6.2).

### L011 — Several financial accounts may feed one Actual account

**Status:** Implemented on `claude/many-to-one-links` (2026-12-09); see
[FINANCIAL_DATA.md](FINANCIAL_DATA.md#several-accounts-in-one-actual-account).

User decision (2026-12-09): "Multiple bank accounts can lead to 1 budget
account". `financial_account_links` drops `UNIQUE(file_id, actual_account_id)`
and keeps its primary key `(file_id, profile_id, account_id)`: one link per
financial account per budget, any number per Actual account. The 409
`financial-actual-account-already-mapped` is gone. The ledger plan already
maps each transaction by its own account; the app's import keeps rows with
different import IDs apart, so the accounts never dedupe against each other.
A transfer between two accounts mapped together becomes two rows in one Actual
account, not an Actual transfer. Budget access still decides whose links count
(`requireProfileBudgetMiddleware`, `holdsBudget`).

The cost: a table rebuild migration, and a `down` that drops all but one link
per Actual account (the budget holder's first). Rejected: one Actual account per financial account (the
user's decision) and a separate "group" table (nothing needs one yet).

### L012 — Unmapping keeps imported rows; re-mapping links them by import ID

**Status:** Implemented on `claude/w1-account-mapping` (2026-12-09); see
[FINANCIAL_DATA.md](FINANCIAL_DATA.md#financial-api).

Decision (coordinator, 2026-12-09): `POST /financial/accounts/:id/unmap`,
scoped like mapping (session, profile, active budget the profile holds),
deletes this budget's `financial_account_links` row and that account's
`financial_transaction_links` rows for this budget in one transaction. Rows
already imported stay in the budget as the user's own while unmapped. Re-mapping adds no
copies: import IDs are stable per canonical transaction, and the coordinator's
import-ID lookup (any account) turns those plan entries into acknowledgements,
so the earlier rows from the new start date follow the bank again in the
account where they sit. History is not moved to the new account. A re-map
never deletes kept rows (coordinator decision, 2026-12-09): removals recorded while the account had no link in the budget are marked
`financial_transaction_links.removal_excluded` at mapping time and never
listed (removals still pending at the unmap keep their link and apply, so a
move or a restore does not leave phantom rows, even before the new start date
(decision D1); a transaction the source restores drops its link in budgets
where its account is unmapped, so a later removal there is excluded again), and removals of unlinked transactions dated before the start date are
not listed (migration `1797105600000-financial-removal-excluded`).
Accounts expose `connections` (provider and connection ID only) so the screen
can group them under connections. New budget accounts created from the screen
start at balance 0; since L015 the next sync adds their Starting Balance row.

Rejected: deleting imported rows on unmap (destroys the user's edits and
categories), moving them to the new account on re-map (silently rewrites
history), ignoring rows outside the new account on re-map (imports every
transaction twice), and keeping transaction links after unmap (bank changes
would keep reaching rows of an account the user stopped importing).

### L013 — Investment data is a portfolio model beside the ledger

**Status:** Implemented. The contract and storage are #38 (2026-12-11); the
Plaid adapter is #39. Activity windows and missing-activity flags are #41:
activity is sent only for the window the reads covered, and a record missing
from a re-read window is flagged, never deleted. The history load is
`claude/w1-2-history-backfill`: the `plaid.activity-backfill` job (owner: the
profile, key: the Item) extends the covered window back two years, and the
window is its only progress state. `GET /plaid/connections` reports it as
`history`. Adding Investments to an Item is
`claude/w1-2-unsupported-investments`: `POST /plaid/items/:id/investments` is
the one path that starts the product on an existing Item, and
`/financial/accounts` reports each investment account's `holdings`. See
[FINANCIAL_DATA.md](FINANCIAL_DATA.md#portfolio) and [PLAID.md](PLAID.md).
Valuation and the value check are W5.1 M1 (`claude/w5-1-m1-valuation`):
pure functions in `financial/portfolio/` build the read models of
`loot-core/src/types/models/portfolio.ts`, served by
`/financial/portfolio/overview` and `/financial/portfolio/accounts/:id`.
Each holding is rounded once to cents before totals are summed; nothing
derived is stored (see FINANCIAL_DATA.md, Valuation and reconciliation).
Tracking rows are W5.1 M2 (`claude/w5-1-m2-tracking`): `LedgerPlan` gains
optional `valuations` (one row per month with a point, 0 when unchanged,
`incomplete` when no read in it valued every holding) and
`LedgerPlanOpening.tracking`; the acknowledgement gains `valuations`, kept
in `portfolio_valuation_rows`. The app writes them only to off-budget
accounts and holds the account `on-budget` otherwise; the mapping refuses an
investment account into an on-budget account in the app and on the server
(`/accounts/:id/map` takes `offBudget`, which only the app can see). Still
derived from the
snapshots: the server stores only which budget row holds each month (see
FINANCIAL_DATA.md, Tracking accounts). The Portfolio overview screen is W5.1 M3a
(`claude/w5-1-m3a-overview`): the app only reads the overview. Its e2e
fixture comes from `/financial/dev/portfolio-fixture`, a route only a server
with `NODE_ENV` `development` or `test` has; a deployment cannot load
invented data into a profile.

Decision (coordinator, W1.2 plan D1, 2026-12-11): W1.2 builds the ingest half
of W5.1 in `financial/portfolio/`, following the approved W5 plan.

- Sources send securities, full per-account holdings and windowed activity in
  the same `SourceBatch` as accounts and transactions, so one connection
  commits in one transaction.
- Quantities and prices are exact integers with their own scales, 0–18.
  The W5 plan's caps of 9 (quantity) and 10 (price) were raised to 18 by the
  coordinator on 2026-12-11. Crypto assets carry up to 18 decimals, and one
  finer position would otherwise reject its account's whole snapshot.
- Holdings are a dated series of full snapshots; an identical re-read writes
  nothing.
- Records are owned by the financial profile and sealed like other financial
  payloads.
- Holdings and activity never become budget rows.
- Valuation, reconciliation, tracking rows and screens are W5.1 proper.

Rejected:

- Holdings as ledger transactions: they are positions, not cash flows.
- Storing only the latest snapshot: history and change detection need the
  series.
- A per-position partial snapshot: a missing position would read as sold.
- Floats for quantities and prices.

### L014 — One review engine in loot-core; the app keeps feedback per person in the budget folder

**Status:** Implemented on `claude/kind-swirles-cbe3a3` (2026-12-11); see
[CATEGORIZATION.md](CATEGORIZATION.md#review-queue-in-the-app).

Decision: the categorization review engine (queue, correction suggestions,
journaled approve/undo, recover) moved from `packages/cli/src/categorization/`
to `packages/loot-core/src/shared/categorization/`, pure TypeScript with no
Node or browser APIs. Its fingerprint uses a pure SHA-256 that matches
`node:crypto` byte for byte, so feedback the CLI saved earlier stays valid.
The CLI bundles the shared engine and keeps its own ledger adapter, sidecar
and model client. The app runs the same engine in the budget worker
(`server/categorization/`, handlers `categorization-*`) over the open budget.

The app's feedback is a JSON file in the budget's folder,
`categorization/<sha256(['app', budgetId, userId or 'local'])>.json`: one
file per signed-in person, as in the CLI. It is not in the uploaded budget
file (uploads carry only the database and metadata), so it is not synced and
other devices do not see it. The CLI's sidecar and the app's file are separate
stores. Corrupt or unsupported feedback fails closed. Decisions gain optional
`batch` and `splitParent` fields so a bulk edit or a split is undone as one
change; the state version stays 1 and older files read unchanged.

The app's writes are a plain category field update (no rule learning) and are
not on Actual's global undo stack: the review's own journaled undo checks
that the transaction is unchanged first.

Rejected: duplicating the engine in the client (two implementations of the
same safety rules), storing feedback in the budget database (it would sync
one person's corrections to everyone who opens the budget, against W6's
per-person rule), and reusing the CLI's sidecar from the app (the browser
cannot read the CLI's cache, and the two run against different copies).

### L015 — Bank balances feed opening rows the budget follows

**Status:** Implemented on `claude/w2-2-balances` (2026-12-11), PR 1 of
`plans/w2-2-reconciliation.md`; see
[FINANCIAL_DATA.md](FINANCIAL_DATA.md#bank-balances-and-opening-rows).

The source contract carries an optional balance per account, signed like
transactions; the financial module keeps the latest per account and source
(`financial_account_balances`, migration
`1797150000000-financial-account-balances`, amount sealed). The ledger plan
gains `openings` (bank balance less the posted rows planned for the account)
and `balances` (per Actual account, the sum of its mapped accounts' bank
balances). Both are optional in the shared `LedgerPlan` so an app and server
of different versions still sync. The app writes each opening as a Starting
Balance row with import ID `big-money:opening:<financial account id>`, finds
it by that ID, and acknowledges its row like a bank row's
(`financial_account_links.opening_transaction_id`, same migration), so a
device that has not received another device's opening holds it as
`missing-row` instead of writing a second (coordinator review, 2026-12-11).

User decisions (2026-12-11): the opening follows the bank until the account
is reconciled (D1), like a bank row, and is not written into an account
holding rows of the user's own (D2). Transfers will be linked automatically
only for unique pairs with a transfer signal on uncategorized rows (D3), and
a transfer between two accounts of one budget account keeps both rows (D4);
those are later PRs of the plan.

The cost: an opening that follows can hide a bank-side gap until the account
is reconciled. Rejected: an opening written once (wrong while Plaid's
history is still arriving, and after a start-date change), storing the
opening's amount on the server (a second source of truth beside the budget
row; only its row ID is stored), waiting for an acknowledged bank row before
writing an opening (strands loans and quiet accounts with no transactions),
and
computing it in the app from budget rows (the app cannot tell rows the bank
sent from rows the user changed).

The check on screen (PR 2, 2026-12-11) keeps the last bank balance in the
budget, not on the server: a synced preference per account plus Actual's
`balance_current`, written in the sync's mutation, and recomputed against the
budget's rows on read. It works offline and follows edits at once. Rejected:
fetching the plan to show the check (a request per account view), and
keeping the last sync result only in memory (gone on reload, missing on other
devices). "Add an adjustment" is Actual's reconciliation transaction, offered
only where no opening follows.

### L016 — Transfers are matched on the server and linked in the budget

**Status:** Implemented on `claude/w2-2-transfers` (2026-12-12), PR 3 of
`plans/w2-2-reconciliation.md`; the review list on
`claude/w2-2-transfer-review` (PR 4, 2026-12-12); see
[FINANCIAL_DATA.md](FINANCIAL_DATA.md#transfers).

The financial module matches the two sides of a transfer across a profile's
accounts after each ingestion, in a pure function, and keeps one match per pair
(`financial_transfer_matches`, evidence sealed). Matching is per profile and
budget-independent; each budget's plan lists only the matches its mapped
accounts can hold (`transfers`, `unlinks`, optional in `LedgerPlan`). The app
writes the link the way "Make transfer" does, directly to the rows and not
through Actual's transfer hooks. Each budget reports what it did, with the
match's revision and the time, into `financial_transfer_applied`.

A pair links without review only when unique, when both sides say they are a
transfer (or one names the other account), when no source says a side is not
one, and when neither row was in a link the user undid; an automatic link is
checked again at every ingestion. Actual's transfer hooks are changed for
bank rows (`imported_id` starting `big-money:`): undoing or deleting one side
keeps the bank row on the other, with its payee and category from before the
link, and never moves it or copies amounts onto it.

A link the user undoes in the budget becomes a rejection on the server. The
budget records each link it makes as a synced preference holding the match's
revision and the rows' payee and category from before, written in the same
change as the link. That tells a link the user undid from one another device
wrote that this copy lacks; the second is waited for (a link at most two
days from its report, an unlink with no limit), never repeated or reported
undone. The coordinator undoes only
links it recorded, so the user's own transfers stay. Unlinks are listed until
each budget reports them, because only the budget knows whether it linked
(a report can be lost).

The user's decisions (link, not a transfer, undo) are made on the server with
the match's revision (`POST /financial/transfers/decide`): a decision on an
old list is refused, never applied to a match that changed under it. The app
then applies the plan without a bank refresh, so the budget follows the
decision at once through the same path as a sync. Undo is a server decision
too (`restore`), allowed only over the user's own last decision.

Rejected: linking in the app from its own rows (the app cannot see the other
profile accounts, and every device would decide alone), one row per budget
for matches (the same pair would be decided several times), Actual's
unchanged hooks (they delete a bank row), linking on a signal from one side
(coordinator review, 2026-12-12: a repayment marked as a transfer took a card
charge out of spending), and reading Actual's change
history (`messages_crdt`) as the record of a link (fresh-context review,
2026-12-12: emptied by a sync reset, absent from backups, and blind to the
revision).

### L017 — Venmo email is parsed apart from the mailbox that fetched it

**Status:** Implemented on `claude/w1-3-venmo-parser` (2026-12-12), milestones
1–3 of `plans/w1-3-venmo-email.md`; see [VENMO.md](VENMO.md).

`src/venmo/` reads already-decoded messages and knows nothing about Gmail.
Fetching, decoding and authenticity checks (DKIM) belong to a later
`src/gmail/` transport, which knows nothing about Venmo.

- The parser is pure. It trusts a message only when the address part of
  `From` is in `VENMO_SENDERS`.
- The adapter is a `SourceAdapter` for one wallet account
  (`provider: 'venmo'`), with `partial` coverage.
- A bank- or card-funded payment adds an offsetting `:funding` leg marked as
  a transfer, so the wallet nets to zero and W2.2 can match the bank debit.
- A payment whose funding is not stated is recorded `unverified` rather than
  guessed.
- Records keep provenance (message ID, received time, From, Subject, parser
  version) but never the body.
- The parser trusts a message only when the transport says it passed DKIM
  (`authenticated`).
- Fields are read only from the lines above the Note, which the other
  person writes.
- Instant transfers are read as fee-inclusive. Card-funded funding legs are
  `unverified`, so they go to review rather than linking on their own.
- The batch version comes from a non-decreasing mailbox cursor that the
  transport passes, times 100, plus the parser version. It never comes from
  `Date` headers.

Rejected:

- A parser that takes raw MIME: it would tie Venmo to one mailbox format.
- Matching the sender on the display name: it is spoofable.
- Versions from the newest `Date` header (the approved plan's decision 8;
  review, 2026-12-12): a sender can set the header, and a read of older mail
  would go backwards and be ignored as stale.
- Converting other currencies.

### L018 — Observations name their counterparty

**Status:** Implemented on `claude/w2-2-counterparty` (2026-12-12), milestone
1 of `plans/w2-2-refunds.md` (W2.2 slice 2, decision 6).

`Observation` gains an optional `counterparty: { name, kind: 'merchant' |
'person', entityId? }`. The financial service validates it and seals it with
the transaction. It is not part of the ledger projection, so budget rows do
not change.

- Plaid fills it from the recognized merchant, with `merchant_entity_id` as
  `entityId`, except on transfers and card payments.
- Venmo fills it with the other party of a payment or refund, always a
  `person`, and raises `PARSER_VERSION` to 2 so mail read before updates
  instead of conflicting.
- Both adapters name it through `counterpartyOf` (trimmed, spaces
  collapsed, none when blank). Matching never compares `kind`.
- Rows stored earlier get theirs when their stored source record is ingested
  again after a refresh. No data migration.

Rejected:

- Comparing descriptions: card descriptors ("FIXTURE SHOP #12 RETURN")
  differ between a purchase and its refund.
- Reading Plaid's `counterparties` array: it adds payment apps and
  institutions, and the merchant fields already cover purchases.

### L019 — Each connection says when it last collected each account

**Status:** Implemented on `claude/w1-1-account-freshness` (2026-12-12); see
FINANCIAL_DATA.md, "When each account was last collected".

Ingestion records collection per account and per connection, in the
financial module's own tables. It does not record it in the provider stores.

- `financial_account_sources` gains `seen_version` and `seen_at`.
- A new `financial_source_versions` table, scoped to a profile, holds each
  connection's newest ingested batch version.
- An account is missing through a connection when its `seen_version` is
  below that connection's newest version.
- An account the source sent but could not read, or whose registration was
  refused, counts as returned, so a rejected record is never read as gone.
  Its date stays.
- `seenAt` is when the source itself fetched the account: the optional
  per-account `observedAt` on `SourceBatch.accounts`. Plaid sets it from
  the stored record's time, because every Plaid batch re-sends the stored
  accounts. It falls back to the batch's.
- Contract: `FinancialAccountListEntity.collections`, one
  `AccountCollection` per connection, so Bank Sync shows each connection's
  own state under that connection.

- Follow-up (2026-12-12): `SourceBatch.accountsComplete` (default true)
  says a batch lists every account; an incomplete one does not move the
  connection's version, so partial sources do not flag. A one-time
  migration flags Plaid accounts dropped before dates began, from what
  `plaid_records` still holds.

Rejected:

- The balance date as freshness: investment accounts report no cash
  balance, and a missing balance deletes its row.
- The newest version taken from the account rows: a batch with no readable
  accounts would never flag them.
- One combined state per account: under one connection it would show
  another connection's time.

### L020 — Refunds are matched on the server and applied in the budget

**Status:** Server side implemented on `claude/w2-2-refund-matching`
(2026-12-12), milestone 2 of `plans/w2-2-refunds.md` (decisions 2–5, 7).
Budget side implemented on `claude/w2-2-refund-apply` (2026-12-12),
milestone 3: `loot-core/src/server/financial-sync/refunds.ts`, run by the
coordinator after transfers, with a synced `refund-link-<match>` record per
match like a transfer's link record. The review queue is implemented on
`claude/w2-2-refund-review` (2026-12-12), milestone 4: the Refunds and
repayments section and "Pays back…", through the app handlers
`financial-refunds-review`, `financial-refund-decide`,
`financial-refund-candidates` and `financial-refund-pick`. The candidates
come from the budget's own bank rows; the pick turns them into server IDs
by their import IDs. The server's pick answer carries `undo`, the steps
that take it back, since only the server knows what the pick changed;
`financial-refund-undo` applies them in order. A refund with no
counterparty is proposed, never linked, on its refund signal and a unique
same-account purchase of its exact amount (coordinator, 2026-12-12, on
`claude/w2-2-refund-no-party`).

`financial/refunds/` owns its tables (`financial_refund_matches`,
`financial_refund_applied`) and follows the transfer module's shape: a pure
`detect.ts`, a sealed repository, a service for detection, plan,
acknowledgement, review, decisions and the user's pick, and a pure
projection. The ledger plan gains `refunds` and `refundUndos`; the
acknowledgement gains `refunds`. Budget rows get only a category, never an
amount change (decision 1).

Transfers and refunds share rows, so each ingestion runs transfer matching
without the rows of linked refunds, then refund matching without the rows of
live transfers (decision 7). `detectTransfers` takes those rows as
`excluded`.

Rejected:

- One match table for transfers and refunds: they differ in shape (an
  inflow per match but several per purchase) and in what the budget does.
- Linking reimbursements without asking: a share of a dinner and a rent
  payment of the same amount look alike.

### L021 — Gmail decoding is pure, and trusts only Gmail's own DKIM result

**Status:** Implemented on `claude/w1-3-gmail-decoding` (2026-12-12); see
[GMAIL.md](GMAIL.md). Fetching is not built.

`src/gmail/` decodes a `format=full` message resource into the email shape
mail sources read. It knows no sender. L017 keeps Venmo apart from it.

- Input is Gmail's structured message, not raw RFC 822. Gmail removes the
  transfer encoding, so the module handles base64url, charsets, RFC 2047
  headers, part choice and HTML to text, without a MIME library.
- `authenticated` comes only from the topmost `Authentication-Results`,
  written by `mx.google.com`: a `dkim=pass` aligned with the domain of the
  one `From` address.
  - Senders can write headers lower down, but not above Gmail's.
  - The header is tokenized by RFC 8601, so quoted strings and comments,
    which can carry sender-written text, cannot forge a result.
  - Each result must be strictly `method=result` plus property pairs, or
    the whole header fails.
  - Gmail's own single `dmarc=pass` for the From domain is also required. A
    quoted MAIL FROM local part can close Gmail's comment early and write
    well-formed results, but Gmail's real DMARC result follows it, so a
    forged one makes two.
- A repeated `From`, `To`, `Date` or `Subject` is rejected, because DKIM
  checks only one copy. The one `To` address is exposed as `recipient`, for
  the connector's replay check.
- MIME nesting is capped at 32 levels.
- HTML is read in one linear pass, without hidden elements, and bodies over
  1 MiB are refused.
- Rejections are a fixed set of reasons, without message content.
- Open, for the connector:
  - replayed receipts, closed by checking `recipient`;
  - mail that carries no results Gmail wrote for it, closed by a
    delivery-block layout check. The risk is accepted until that check is
    confirmed on real headers.

Rejected:

- `format=raw` with a MIME parser of our own or a new dependency: a larger
  surface for no gain while Gmail already splits the parts.
- Trusting DMARC or SPF results, or any `Authentication-Results` header:
  SPF does not cover `From`, and lower headers can be forged.

### L022 — A linked funding match owns derived wallet rows

**Status:** Server side implemented on `claude/w2-2-wallets-m2`
(2026-12-12), milestone 2 of `plans/w2-2-wallets.md` (decisions 3 and 4,
with the coordinator's conditions). The budget side is implemented on
`claude/w2-2-wallets-m3` (milestone 3,
`loot-core/src/server/financial-sync/wallet-rows.ts`). The review queue
lists proposed funding matches on `claude/w2-2-wallets-m4` (milestone 4:
`TransferReviewEntry.funding`, `TransferReviewItem.funding`). Accepted
on a Plaid Sandbox run with invented Venmo mail (milestone 5, ROADMAP
W2.2 slice 3).

A wallet payment whose funding the source could not settle (a card-funded
payment's unverified `:funding` leg; a payment that did not say how it was
paid) is paired with a card or bank row naming the wallet by a **funding
match**. Funding matches are transfer matches whose sealed evidence carries
`funding: { kind: 'card' | 'unstated', fee }`; they need no new table. They
are only ever proposed, and never listed for review before milestone 4.

While a funding match is linked, the plan's `walletRows` lists the rows it
adds to the wallet, each found by its own imported ID and owned by the
match, never by the source:

- `big-money:funding:<match>`: the leg, at the card or bank row's amount
  (X plus the fee for a card), which the transfer's in-side names, so the
  two sides of the link are equal and opposite and Actual's transfer rules
  hold;
- `big-money:fee:<match>`: −fee, for a card;
- `big-money:payment:<match>`: the −X payment, for unstated funding.

The source's own unverified row is never written. Re-reading the source
changes none of these rows, since they come from the match alone. When the
match stops being linked (unlink, rejection, Undo, or a source row's
removal dissolving it) the rows leave the list, and the budget deletes the
derived rows the list no longer names. There is no acknowledgement table:
the imported ID is the identity, as for openings. The bank balance check
is untouched: derived rows sit only in the wallet, which reports no balance,
and the card or bank row keeps its bank amount.

Rejected:

- Writing the source's leg at X plus the fee: the next ingestion would
  send X again and fight the plan.
- Splitting the card's row into the transfer and the fee: Actual's splits
  of imported rows are fragile, and linked rows must be unsplit.
- A separate `financial/fundings/` module: review, decisions, Undo and the
  budget's acknowledgement would be copied from transfers.

### L023 — Alerts are a server module; a profile owns its alerts

**Status:** Milestone 1 implemented on `claude/alerts-framework-35cda9`
(2026-12-12): `packages/sync-server/src/alerts/`, migration
`1797400000000-alerts`. Plan: `plans/alerts.md` (W10); contract:
[ALERTS.md](ALERTS.md).

Alerts are evaluated on the server, as background jobs (L007), not in the
app: the owner's server runs all the time, so an alert can reach them with
no device open, and one evaluation serves every device. A **source** is a
pure function from facts other modules already expose to a complete report
for one alert type (what is open, what it cannot judge yet); the alerts
service upserts and resolves from it. Sources read other modules through
their own read functions (`plaidConnections()`, `connectionHealth()`),
never their tables.

Storage ownership:

- `alerts` belongs to a financial profile (L010), like the data it
  describes, with a foreign key and `ON DELETE CASCADE`. One row per
  profile, type and dedupe key, reopened in place, so raising is idempotent
  under overlapping jobs. The payload is sealed with the vault (Plaid's
  key), bound to its profile and id.
- `alert_user_state` belongs to the person: read and dismissed per member,
  so a profile with several members raises once and each sees their own
  state. It goes with the person (`users` cascade) or the alert.
- Delivery endpoints and preferences (W10.2–W10.3) will belong to the
  person, not the profile.

- `alert_evaluations` keeps the latest evaluation time applied per profile
  and type; an older report changes nothing.
- Retention: the hourly sweep deletes alerts resolved more than 30 days ago;
  an evaluation deletes the alerts of a subject the source no longer
  watches (a removed connection). Member state goes with them.

Evaluation is queued once a refresh attempt's result is recorded (the job
framework's `afterOutcome` hook), by a new Plaid webhook, by a connection's
removal, and by an hourly system sweep that also covers profiles with open
alerts. `connectors.refresh` stays provider- and alert-neutral: the hook is
a callback `background-jobs.ts` supplies.

Rejected:

- Evaluating in the app (loot-core): nothing fires while no app is open,
  and each device would raise its own copy. Budget-side alerts, which only
  the app can compute, are planned as reports the app sends (W10.4).
- One alert row per member: a profile's condition would be raised and
  resolved once per person, and a later member would see none of the
  history.
- A notifier outside the server (a cron script posting to a push service):
  no inbox, no dedupe, and amounts in plain text at a third party.

### L024 — Backups are age-encrypted to a public key; the vault key stays out

**Status:** M1 implemented on `claude/w8-2-backup-restore-0acf11`
(2026-12-12, plan `plans/w8-2-backup.md`): backup on demand and restore from
the command line, with the drill test. M2 (2026-12-12, branch
`claude/w8-2-m2-backup-schedule`): `backups.run`, a `system` job on a cron
schedule that writes a backup and then prunes to 7 daily, 4 ISO-weekly and
12 monthly (periods that have a backup, UTC; only our own file names are
ever deleted); a read-only backup before startup applies pending migrations,
which stops the upgrade if it fails; and `/health` times and flags; a `backup.attention` alert (W10) on the server owner's personal profile when a run fails for good or none succeeded in 48 hours. The
backup job registers without Plaid, so backups alone start the job system.
M2.1 (2026-12-12, branch `claude/w8-2-m2-1-backups-default`): on by
default. With no `BACKUP_DIR` they go to `<data>/backups` (restore leaves
it in place). The owner's switch and the **public** key are stored in a
`backup_settings` row (migration `1797600000000-backup-settings`), read at
each run. The key pair is made in the app (age in the browser, secure
contexts only) and only the public half is posted to the owner-only
`/backups` routes, so the server still never holds a key that opens a
backup. `BACKUP=off`, `BACKUP_DIR` and `BACKUP_RECIPIENTS` win over the
stored values, and off stops the off-site copy too. Replacing a stored key
needs an explicit `replace`; the time is kept (`key_changed_at`), logged
with the owner's user id, and raised as a `backup.key-changed` info event.
Alerts are now gated on the vault key, not on Plaid: their payloads were
always sealed with `PLAID_ENCRYPTION_KEY`, which other connectors use
without Plaid too, so a server with backups and the key gets backup alerts.
The unauthenticated `/health` says only `ok` or `attention` of backups,
leaves them out when off, and never why (no key, same disk): that is the
owner's, in Settings and the alert. Restore keeps a `BACKUP_DIR` at the top
of the target and refuses one deeper inside. M3 (2026-12-12, branch `claude/w8-2-m3-offsite`): an optional off-site
copy, `backups.offsite`, a separate `system` job that mirrors `BACKUP_DIR`
into an S3-compatible bucket (`BACKUP_S3_…`, signed with `aws4fetch`'s
SigV4 signer) after each backup and once per start, pruning the bucket with
the same retention; a refused delete is skipped. The bucket is untrusted
storage: its `.sha256` is not an integrity check, the restore is. Settings
are checked before the server takes its lock. Contract: [BACKUP.md](BACKUP.md).

A backup is the whole server: `account.sqlite`, every budget blob and group
database the snapshot's `files` rows name, and `.migrate`. It is a gzipped tar
encrypted with age to public keys only (`BACKUP_RECIPIENTS`), using
`age-encryption` and `tar`. The server never holds a key that opens a backup;
the owner keeps the private key offline and gives it only to restore. The
vault key (`PLAID_ENCRYPTION_KEY`), `config.json` and `.env` files are never
in a backup, so a restore needs both keys and one leak opens neither. SQLite
files are copied with the online backup API; blobs rely on the sync server's
atomic writes. Restore writes into an empty folder (or moves a non-empty one
aside with `--replace`), after checking the outer checksum, every file against
the manifest, integrity, known migrations and the vault key; pending
migrations run on the next server start.

Because the public key is not secret, anyone who can write to the backup
folder can plant a valid backup. The server records each backup's checksum in
`backup-history.log` in its data folder, and restore refuses a backup no
history lists unless the owner passes `--allow-unknown` and confirms the
manifest's time and machine. Restore lists every archive entry before writing
any (regular files on known paths, each once, exactly the manifest's files at
its sizes), does every fallible step on a staged copy, and only then swaps it
in (old contents into `<target>/.before-restore-<time>/`, so a mount point
works), putting everything back if the swap fails. A running server holds an
exclusive SQLite lock on `<data>/.server.lock.sqlite` for its lifetime (taken
in `app.ts` before migrations, waiting up to 30 s); the OS releases it when
the process ends in any way. Restore holds the same lock for its whole run and
refuses while a server holds it. The lock needs a local file system: the data
folder must not be on NFS, SMB or iCloud, nor shared by two containers. The
backup's hash is recorded before upload, so every uploaded backup is known.

Rejected: a symmetric backup key (the server would hold it, so its disk
would open every backup) and restic or borg (an external binary, still
needing our snapshot). Consequence: losing the backup key loses the backups;
losing the vault key loses sealed bank data in them. Source:
`packages/sync-server/src/backups/`.

### L025 — A transaction's first arrival is plain metadata; event alerts read it

**Status:** implemented on `claude/alerts-m4-1-large-transactions`
(2026-12-12, W10 M4.1, plan `plans/alerts.md` M4, decisions 2 and 6 approved
by the coordinator). Migration `1797500000000-financial-first-seen`.
Contracts: [FINANCIAL_DATA.md](FINANCIAL_DATA.md) (When a transaction first
arrived), [ALERTS.md](ALERTS.md) (events, `transaction.large`).

- **W2 owns the column.** `financial_transactions.first_seen_at` is written
  by the financial repository on insert only. The financial service exposes
  `transactionsFirstSeenSince(since)` and `transactionsById(ids)`. Alerts
  read these through the service, never the table (L023's rule).
- **Plain, like ids and versions.** It reveals when activity reached the
  server, never what it was. Sealing it would make "what is new" a
  decryption of every transaction on every evaluation.
- **Existing rows are history.** The migration dates them to when it ran.
- **Events beside conditions.** An event alert (`transaction.large`) is one
  row per key that is never raised again once it exists. It resolves when
  its fact goes away (the charge is removed, or matched as a transfer
  between the person's own accounts), or after 7 days, from the sweep.
- **What counts as new.** A source judges a connection's transactions only
  if they arrived after that connection's cutoff, and only if dated within
  3 days of their arrival. The cutoff starts at the first evaluation after
  the connection's initial import is in: a refresh worked **and** it has
  delivered transactions (the financial service's
  `connectionsWithTransactions()`), or it was linked 7 days ago. A first
  refresh that worked but found nothing (the bank still preparing the
  import) starts nothing. A new link's or a re-link's initial import, and
  loaded history, therefore never alert. The cutoff per connection is
  alerts' own state (`alert_subject_marks`).
- **What the plain alert columns still show (to fix in M4.2).** A
  `transaction.large` row's `type`, `dedupe_key` (`txn:<canonical id>`)
  and times are plain, so someone who can read the database learns which
  canonical transactions were large outflows and when they arrived or
  resolved; amounts, merchants and accounts stay sealed. Pending or posted
  is sealed (the variant is a neutral `event`). M4.2 replaces the key with
  an HMAC of the canonical id, keyed per profile from the vault, and finds
  open alerts by their sealed payloads.

Rejected:

- Using the sealed `observedAt`: every evaluation would open every
  payload, and it is the source's fetch time, not the server's arrival.
- A per-profile watermark only: a connection added later would alert on
  its own initial import.
- Waiting days for a possible transfer match before alerting: the alert
  would come too late to matter.

### L026 — Alert settings belong to alerts; dedupe keys are keyed digests

**Status:** implemented on `claude/alerts-m4-2-settings` (2026-12-12, W10
M4.2, plan `plans/alerts.md` M4, decisions 6 and 7; the key digest from the
coordinator's review of #98). Migration `1797600000000-alert-settings`.
Contract: [ALERTS.md](ALERTS.md) (Settings, `transaction.large`,
`balance.low`).

- **Alerts own their settings.** `alert_profile_settings` (what a profile
  is told: a row per switchable type, `params` sealed with the profile and
  type bound in) and `alert_person_settings` (a person's timezone and
  summary time) are alerts' tables. They check account ids and currencies
  against the financial service's `accounts()` for the same profile, never
  its tables.
- **`connection.attention` cannot be switched off.** It is how the person
  learns that collecting stopped.
- **Dedupe keys that would name a transaction or an account are digests.**
  The vault (`plaid/vault.ts`) gains `digest(value, context)`: HMAC-SHA-256
  under a key derived (HKDF) from the master key for the context alone.
  Alerts use the context `alert-key:<profileId>`, so the same transaction
  in two profiles gets unrelated keys, and nothing in the database turns a
  key back into an id. Sources find their open alerts by sealed payloads.
  This replaces L025's plain `txn:<id>` key; rows raised under it keep it
  until they resolve. **Bound on that leak:** an event is open at most 7
  days (the hourly sweep resolves it), and a resolved alert is purged 30
  days after it resolves, so the last plain key leaves the database at
  most about 37 days after this ships. No new plain key is written.
- **Settings decide inside the transaction.** Turning a type off resolves
  its alerts and stamps the type's evaluation time in one transaction, and
  `apply` reads whether the type is on in its own. A slow evaluation
  cannot reopen what turning off resolved. Unreadable settings read as the
  defaults rather than failing the evaluation.
- **Still plain:** an alert's type and times, the settings' `enabled` flag
  and `enabled_at`, and a person's timezone and summary time (needed by the
  M4.4 schedule; a timezone says roughly where someone is, which their
  sessions already show).

Rejected:

- Sealing `dedupe_key`: it is the unique index that makes raising
  idempotent across evaluations, so it must be deterministic.
- Settings inside the financial module: they are about what alerts raise,
  and only alerts read them.

### L027 — A replacement's budget undo stays on the device that made it

**Status:** implemented on `claude/w2-3-replace-m2-budget` (2026-12-12, W2.3
slice 4 M2b, plan `plans/w2-3-replace.md`; from the coordinator's reviews of
#111). Contract: [FINANCIAL_DATA.md](FINANCIAL_DATA.md) (Replacing a
source).

- **The record is device-local.** `big_money_replacements` (account, CRDT
  node, record) is a table of the budget's own database, created on demand
  like `messages_pending`, and never written through the CRDT. It holds the
  taken-over rows' previous import IDs and the replacement's phase. Only the
  device whose node wrote it reads it: a whole-file download carries the
  table to a device with a new node, which ignores it. An exported or
  imported file drops the table (`cloud-storage.ts`, `importers/actual.ts`,
  as with `kvcache`), so any other node's rows a device holds are its own,
  from before a reset: at its next sync, replacement or undo it takes on
  a half-done one and drops a confirmed one. A budget folder copied by
  hand, or a desktop backup restored onto another device, carries the
  table under the same node; that is rare, and a shared node already
  breaks the CRDT itself.
- **Why not a synced preference:** a second device syncing while the first
  device's server call was in flight would settle the record wrongly (see
  that the new link was not mapped yet and put the rows back), and a large
  record would sit in the CRDT log for good.
- **Two phases, record first in and last out.** The record is written as
  `budget-written` before the server call and the rows' batch, and marked
  `server-confirmed` after the server answers. It is deleted only after
  the batch that restores the rows has applied. The writing device
  settles a `budget-written` record against the server at its next sync,
  map or undo.
- **Undo only on that device.** Other devices see the rows change through
  the sync, and get no undo. Above 20,000 taken-over rows there is no undo
  at all (the preview says `none`), and the record goes once the server
  confirms.

Rejected:

- A synced record that names the writing device and makes others wait: it
  still puts the record in the CRDT log, for an undo that is worth having
  only on the device where the owner just replaced.

### L028 — Plaid is the only connector the app offers

**Status:** implemented on `claude/plaid-only-connections` (2026-12-14,
owner's decision). Contract: [PLAID.md](PLAID.md) (Connections Screen).

- **One way in.** Accounts are connected only through Plaid, on Connections
  (`components/banksync/`). The client no longer offers Actual's providers
  (GoCardless, SimpleFIN, Pluggy.ai, Enable Banking, Akahu) or per-account
  linking. Refresh, and the automatic update on the `bank-sync-interval`
  pref, run `financial-sync` for Plaid-mapped accounts only.
- **Removed below the UI too (2026-12-20, owner).** The providers' server
  routers (`/gocardless`, `/simplefin`, `/pluggyai`, `/akahu`,
  `/enablebanking`), their loot-core handlers (`accounts-bank-sync`,
  `simplefin-batch-sync`, linking, status, setup), the app's setup modals
  and callback routes, `api.runBankSync` and `actual server bank-sync` are
  gone. Kept for stored data: the `SYNC_PROVIDERS` values of
  `account_sync_source`, the provider `SecretName`s and `CONNECTOR_SECRETS`
  groups (the profile-secrets migration still moves them), and the
  `bank_sync_status` messages an old linked account shows.
- **Budgets linked before.** An account already linked to one of Actual's
  providers is no longer refreshed through it, and its menu keeps "Unlink
  account" (`isOnActualBankSync`, desktop and phone, and the failed-update
  banner) so it can become a plain account and then be mapped from Plaid.
  W2.3's replacement of Actual's own sync is dropped.

Rejected:

- Deleting the provider modules from the server and loot-core in the same
  change: it touches shared Actual code and migrations for no visible gain.

### L029 — Phones are alert channels, end-to-end encrypted through Bark

**Status:** implemented on `claude/alerts-m3-bark` (2026-12-12, W10 M3,
plan `plans/alerts.md` M3 Bark spike, approved with the coordinator's
adjustments). Migration `1797700000000-alert-delivery`. Contract:
[ALERTS.md](ALERTS.md) (Channels, Phone delivery).

- **Alerts own delivery.** `alert_channels` and `alert_deliveries` are
  alerts' tables, scoped to a profile; a channel belongs to one person in
  it. Delivery reads alerts only through the alert service (`list`,
  `occurrences`) and a person's settings through `readPersonSettings`.
- **The trust boundary is the phone.** Bark's server and Apple are outside
  it: they see the device key, IV, an opaque id and the ciphertext, never
  the text or the link (AES-256-GCM, a key Big Money makes and shows once).
  The channel's server, device key, AES key and app URL are sealed together
  with the vault, bound to profile, person and channel.
- **Outbound requests:** the sync server now calls a Bark server (https
  only, no credentials in the URL, redirects refused, 10 s timeout). Any
  member may send only to `api.day.app`; another Bark server is for the
  server owner, since a request to an arbitrary host with its status code
  read back would let a member probe private and tailnet addresses. Tests
  use a fake server on localhost; CI never calls `api.day.app`.
- **Delivery is a job.** `alerts.deliver` (owner: the profile, payload: a
  channel id) sends what is due; evaluation only queues. A delivery failure
  never undoes an evaluation. Runs can overlap (jobs are keyed per due
  time), so each run claims its rows in a transaction before sending.
- **The tap opens the app by alert id only**, at the origin the person set
  the phone up from.
- **Deliveries are not deleted with their alert:** a deleted alert's pushes
  still count toward the hourly cap. The sweep purges them after two days.

Rejected:

- Web Push for now: it needs the server on HTTPS the phone trusts and the
  Home Screen app; the owner's Tailscale is often off (plan, Bark spike).
- Bark's CBC or ECB modes, and plain (unencrypted) Bark pushes.
- A QR code for the key: no QR library in the repository; copy buttons
  instead.

### L030 — Balance history is recorded by the financial module, per day

**Status:** implemented on `claude/balance-history` (2026-12-15), server only;
no route reads it until the wealth home (W9.1). Contract:
[FINANCIAL_DATA.md](FINANCIAL_DATA.md#balance-history).

- **Beside the latest balance, at the same write.** Each balance ingestion
  accepts is also kept in `financial_balance_history` (migration
  `1797800000000-financial-balance-history`): one row per account, source and
  UTC day of the as-of time. Profile-scoped, amount sealed and bound to its day.
- **Why the ledger is not enough.** A loan with no transactions has one opening
  row that follows the latest balance, so its past changes with every refresh.
- **Investments stay in the portfolio.** Their holding snapshots already keep
  the past; a second record would count it twice, so the service skips them.
- **Nothing is invented.** No backfill, and no row for a day no source dated.
  Readers show that as unknown or carry the last balance forward.

Rejected:

- Keeping every reading: refreshes run several times a day, and a wealth chart
  needs one value per day.
- Writing dated rows into the budget: they would look like spending in it.

### L031 — Recurring payments are detected in the budget, on each device

**Status:** implemented on `claude/w4-automatic-detection` (2026-12-15, W4.3
M1). Code: `packages/loot-core/src/server/schedules/detection.ts`.

- **In the app, not the sync server.** Only the app can read the budget, whose
  payees, merges and schedules decide what counts as recurring. The scan runs in
  the budget engine, three seconds after the last change.
- **One place to notice new transactions.** Bank sync, file import and another
  device's changes all end in the engine's `applied` sync event. A new row with
  the bank's id or payee text asks for a scan; a row typed by hand waits for the
  daily one, which follows any finished sync.
- **Results belong to the device, decisions to the budget.** The last result is
  kept in `metadata.json` (`scheduleDetection`, removed from uploads), since any
  device can make it again. Dismissals are synced preferences, one per
  suggestion (`dismissed-schedule:<key>`), so two devices that dismiss while
  apart keep both; the earlier single list is still read.
- **Checked again on every read:** merged payees, closed accounts, dismissals and
  schedules, so a change after the scan counts at once.
- **What a dismissal covers:** account, payee (and payees merged into it),
  direction, and cadence, where weekly to monthly is one cadence because the
  best match moves between them as history grows.
- **What counts as stopped:** the next payment is overdue by more than half a
  period plus 2 days at the account's latest transaction, leaving out rows dated
  in the future. Not measured against today, so an account that has not synced
  keeps its suggestions. Only the best match of each cadence and amount is
  judged, and by the rhythm its last charges really had, or a stopped weekly
  charge would return as a monthly one.
- **What counts as scheduled:** a repeating schedule, completed ones too, never a
  one-time one, with the same
  payee, the same or no account, and an amount within 7.5%. Another amount at
  the same merchant is still suggested.

Rejected:

- A job on the sync server: it holds bank records, not the budget.
- Syncing the results: every device would rewrite the others' list.

### L033 — One closing price per security and day

**Status:** implemented on `claude/w5-1-daily-closes` (2026-12-15, W5.1),
server only; no route reads it until the holdings API. Contract:
[FINANCIAL_DATA.md](FINANCIAL_DATA.md#daily-closing-prices).

- **At the same write as the security.** Each accepted security with a dated
  close also writes `portfolio_close_prices`, keyed by the price's own date and
  deleted with the security.
- **Why the snapshots are not enough.** A holding snapshot keeps the broker's
  price at each read, which can be from the middle of a day, so it cannot give
  a day change against the previous close.
- **Nothing is invented.** No backfill, and no row for a day without a close.

Rejected:

- Keying by the day of the read: a Friday close read on Monday would become
  Monday's.
- Recording an undated close under the read's day, for the same reason.
- A history of every read: refreshes run several times a day, and only the
  day's last close is used.

### L034 — The holdings read model

**Status:** implemented on `claude/w5-1-holdings-api` (2026-12-15, W5.1),
server only; the Portfolio page reads it next. Contract:
[FINANCIAL_DATA.md](FINANCIAL_DATA.md#day-change) (Day change, Money added, One
security at several brokers).

- **The server sends positions, not combined rows.** A screen filters by
  account and then combines, so the sums depend on the filter. Each position
  carries the `holdingId` to combine by; every figure in it is exact.
- **Securities are matched when read.** Storage keeps one per connection, so a
  wrong match is fixed by the rule and needs no data repair.
- **Coverage is stored.** The financial module kept activity records but not
  which dates had been read, so it could not tell "no deposit" from "never
  looked". One row per connection says so, with the time the source was asked:
  holdings are read more often, and can show a deposit or a split that no
  activity read has seen. It also keeps the date of each record refused, so one
  bad record hides its own days only.
- **Records must account for the change.** Having read the activity is not
  enough: a broker can show shares or cash before it posts why. Money added is
  worked out only between two days whose records, each used once, give exactly
  the change in shares and cash; the days between are one combined period.
- **A holding ID is for one read.** It follows what the sources say now, so it
  can change; nothing stores it.

Rejected:

- Using the latest earlier close whatever its age: a week's move would be
  called a day's.
- Counting an unreadable activity record as zero: its money would be shown as
  a market gain or loss.
- Matching records to changes within a few days of each other: it took three
  rounds of cases, and one record could still explain two changes.
- Matching by ticker alone: one ticker can be two companies in two countries,
  or two bonds of one issuer.

### L035 — Models are asked only by the server, through named tasks

**Status:** implemented on `claude/w11-model-layer-plan` (2026-12-15, W11 M1,
plan `plans/w11-model-layer.md`, approved by the owner). Migration
`1798100000000-inference`. Contract: [INFERENCE.md](INFERENCE.md).

- **A task, not a prompt.** Features call `runTask(id, input)`. The server owns
  the prompt, schema, check and data class, so the route is no open proxy and a
  new use gets its privacy reviewed in code.
- **The trust boundary is the server.** It sees the fields a task sends even
  when the budget is end-to-end encrypted. In return the key never stays in a
  browser and one limit covers every device.
- **The data class is checked before any adapter**, from stored settings only.
  What the plan leaves to the owner is refused until a task needs it and asks.
- **Outbound requests:** Google's API at a fixed address, or one private address
  that only the server owner can set. "Local" may see everything, so a public
  address is refused when saved and again when connecting, and so are cloud
  metadata addresses. No redirects. Ollama's `cloud` tags are refused, but a
  private server can still forward, so Settings promises only the address.
- **Being the server owner is checked on the caller and the profile**, so it
  still holds if profiles get several members (W6.2).
- **Settings and the sealed key belong to a profile**, like connector secrets.
- **Models change nothing.** They return checked suggestions.

Rejected:

- Google's `generateContent`, which the plan had in mind: Google now calls it
  legacy. The Interactions API is used with storage turned off.
- Provider SDKs: two small translations over `fetch` are easier to check.
- Falling back from a local model to a cloud one: it would widen who sees the
  data without asking.
- An environment switch for Gemini's address, to test against: it could send
  the key elsewhere. Tests pass a fake address in code.

### L036 — The server decides what a model is told about a transaction

**Status:** implemented on `claude/w11-category-suggestions` (2026-12-15, W11
M2). Migration `1798200000000-inference-suggestions`. Contract:
[INFERENCE.md](INFERENCE.md), [CATEGORIZATION.md](CATEGORIZATION.md).

- **The app sends IDs, not text.** The server finds each transaction in the
  profile's own bank records and decides there whether it may be asked about
  and under what name. What a person typed cannot be sent, and the rule holds
  for any client. The cost: rows with no bank record get no suggestion.
- **Unknown is left out.** A source must say "merchant" and "not a transfer",
  and for a cloud provider it must have recognized the business (an
  `entityId`): a bare merchant name can be a person's. Only a model on the
  owner's network is asked without that. A round is tied to the provider its
  rows were chosen for.
- **Consent is for one key on one tier**, and is taken back when either or the
  provider changes.
- **AI is turned off once, by the migration.** Who turned it on in milestone 1
  agreed to a connection test that sent nothing of theirs.
- **No second store.** A suggestion is an entry in Review's feedback (L014),
  source `ai`. The server keeps only a sealed cache of answers, with no
  transaction in it.
- **Cap, cache and pause are the profile's, on the server**, so every device
  shares them.

Rejected:

- Sending payee names from the app: simpler, and it would cover manual rows,
  but the server could not tell a person from a business.
- A background job after each bank sync: it would ask about rows the owner's
  rules or corrections already answer, which only the app knows.
- Guessing at a person-to-person payment by what a name looks like.

### L037 — A month of scheduled payments is worked out from links, in the client

**Status:** the calculation is implemented on
`claude/w4-schedule-month-figures` (2026-12-15, W4.2); the Schedules page shows it.
Code: `packages/loot-core/src/shared/schedule-month.ts` and
`schedule-matching.ts`.

- **Paid means a linked transaction.** A schedule stores only its next date, so
  the rest of the month comes from its recurrence, and what was paid from the
  transactions linked to it.
- **Each payment is for exactly one date, decided over the whole history.** Of
  every way to match the payments to the dates, in order, the likeliest is
  taken: payments near their dates, allowing for a habit of paying some days
  early or late, few dates passed over, few paid twice. Two whole payments on
  one date pay the one before it too when that is unpaid, or else the oldest
  still owed; parts that come to about the expected amount stay together. The
  month is cut out afterwards, so a date gives the same answer from every
  month. All linked transactions are read for this
  (`getLinkedTransactionsQuery`).
- **Some histories cannot be told apart, and then a date can read wrong either
  way.** Paid five days early every week and two days late every week are the
  same days. They are told apart when the payments go back to the schedule's
  first date; otherwise the nearer reading is taken. Where payments are far from
  their dates by a different number of days each time (up to 5 for a weekly
  bill, 15 for a monthly one), about 1 or 2 histories in 100 made at random have
  a date read wrong. In those a paid date reads as unpaid, and in most of them
  an unpaid date also reads as paid, so "left" can be one payment too high or
  too low. A date skipped just before one paid twice reads as missed and paid
  late.
- **A payment counts in the month of the date it is for**, not the month it was
  made: January's rent paid on December 30 is January's. A late bill leaves
  "left" when it is paid and counts in the month it was due. The current month
  also takes on what is still owed from before it, so an unpaid date is owed
  both there and in its own month; a payment is only ever in one.
- **This can differ from the app's own next date** (`next_date`), which the
  engine moves by a simpler rule: any payment from two days before it on, and
  then on to the first date from today. So a bill paid a week early is paid
  here while the app still waits on it, and when a payment comes in late, the
  unpaid dates after it are overdue here until the app next runs its schedules
  and passes over them.
- **A date the schedule moved past without a link is `unmatched`**, counted
  apart and in no other total. It was skipped, or paid and never linked;
  nothing stored says which.
- **Transfers are not payments.** A linked transfer links both sides, and the
  one on the schedule's account counts, whoever the schedule says it pays. A
  split counts whole, not its parts. Off-budget accounts count like others.
- **Amounts are never invented.** An estimate marks its total `isAbout`; an
  unknown amount is counted in `unknownCount`, not added as zero. A schedule
  without an amount is income once money arrives for it.

Rejected:

- Recording what happened to each date when it happens: a new synced table,
  empty for every month before it.
- Matching inside one month, with a few dates around it: later payments piled
  onto its last date, and two months could both count a payment.
- Giving every payment to the oldest date still owed: the answer would change once
  the app moved the schedule on.

### L038 — The owner says what kind a schedule is; the app guesses only for loans

**Status:** implemented on `claude/w4-schedule-kind` (2026-12-15, the first
part of W4.3 M3). Migration `1797361200000_add_schedule_kind`. Code:
`packages/loot-core/src/shared/schedule-kind.ts`.

- **Stored on the schedule**, in a nullable `kind` column, so it syncs, undoes
  and is deleted with it. Null means nobody said.
- **Read from the data, never stored:** income from the amount's sign, a
  transfer from a payee that is one of the owner's accounts.
- **The one guess is a loan payment:** a transfer out to an off-budget account
  whose first balance was below zero, or one the owner put under loans on the
  Wealth page. It is worked out from the budget alone, so it holds offline, and
  is always labelled as a guess. The owner can answer "Transfer" instead.
- **Everything else has no kind** until the owner sets one. A name, an amount or
  a rhythm does not tell a bill from a subscription, so suggestions do not
  claim one either.
- **A loan payment counts as a payment** in the month's totals, though the
  money moves between accounts (L037). A card payment stays a transfer: what
  was bought with the card is already counted.

Rejected:

- A synced preference per schedule, as for an account's Wealth group: it would
  outlive the schedule, and undo would miss it.
- Guessing from merchant names or a model: it would put a guess in the totals
  of each kind.

### L039 — Only a schedule's first owed date can be posted or skipped

**Status:** implemented on `claude/w4-schedule-list` (2026-12-15, W4.3 M3).
Code: `getNextOwed` in `packages/loot-core/src/shared/schedule-month.ts`, and
`packages/loot-core/src/server/schedules/app.ts`.

- **The engine keeps one place per schedule** (`next_date`), so dates are dealt
  with in order. The first date from there that nothing paid yet (L037) is the
  one that can be acted on; it is later than `next_date` from a payment until
  the app's daily run.
- **The page names the date, and the engine checks it.**
  `schedule/post-transaction` and `schedule/skip-next-date` take an optional
  `date`. The engine works out the first owed date itself and changes nothing
  when it is another one (`date-changed`), so a page that is behind, or a second
  click, cannot act on the wrong date. Skipping moves past the date named.
- **A payment is offered only where it would count.** One dated today is refused
  when it would be read as paying a different date.
- **Dates passed with no payment are listed from the day a schedule was made**,
  as it may start years before. Nothing stores that day, so it is read from the
  log of changes (`schedule/get-created-dates`). Where the log was cleared, as
  by a sync reset, the list starts at the first date paid.
- **An account's rows pass their date too** (`actOnPreviews.ts`, on
  `claude/w4-schedule-row-date`): a row for a date to come has it in its id
  (`preview/<schedule>/<date>`). Several rows are done oldest first, and a
  refusal is said.
- **Without a `date` they act on `next_date`, as before.** Only outside callers
  still do so.

## Boundaries still to decide

These are planned work, not implemented architecture:

- Household sharing between accounts (W6.2): deferred by the user
  (2026-12-09). Profiles and `profile_members` keep it possible; people stay
  separate until then.
- Gmail authorization and Venmo email ingestion, with any scraping job designed
  separately; PayPal and Fidelity connection paths still need validation.
- Integration of the categorization review and optional local model with
  canonical financial ingestion, and shared or synced feedback; see
  [CATEGORIZATION.md](CATEGORIZATION.md) for the implemented CLI and app
  workflows (L014).
- Portfolio valuation, reconciliation, and how activity (cancels included)
  turns into positions; ownership and ingestion are L013.
- Reconciliation previews. Refresh scheduling runs on the job framework (L007);
  the refresh job is W1's (L009) and is registered when Plaid is
  configured.

Use [ROADMAP.md](ROADMAP.md) for priorities, dependencies, and completion gates.

## Maintaining this ledger

When a change alters storage ownership, a shared contract, an integration or trust
boundary, or module responsibilities, update this ledger in the same task.
Record the choice, reason, consequences, implementation status, and a source or
commit reference. Update detailed contracts in their existing documents and link
them here. Keep planned choices explicitly marked until acceptance evidence exists.

Retain historical rationale when replacing a decision: mark its entry superseded
and link to the replacement entry with the next `L` number. Routine implementation
changes belong in Git history. Review is complete when affected ledger entries
match the implemented code and remaining limitations are explicit.

### L040 — Categorize applies suggestions the owner has not seen

- **Decision (2026-12-15, owner):** Review has Categorize on a row and
  Categorize all for the list. A press is the owner's acceptance of whatever
  is suggested for those rows, by a correction, a rule or the AI. It amends
  the earlier rule that nothing is applied before it was shown.
- **Still true:** nothing is applied without a press, what may be sent is
  decided as before (L036), a category already set is never replaced, and the
  whole press is one batch that Undo takes back.
- **Contract:** `categorization-ask-ai` takes an optional `only`, the
  transaction IDs to ask about. Applying goes through `categorization-approve`,
  with the suggestion each row has at that moment.
- **In Accounts too (2026-12-16, owner):** the same two buttons there apply
  through `categorization-apply-suggestions`, which the app's undo covers, since
  Review's reaches only what Review did.
- **Amended by L044:** categorizing as transactions arrive, with no press, was
  rejected here; the owner may now turn it on.

### L041 — The owner may let AI be told any name

**Status:** implemented on `claude/w11-send-all-names` (2026-12-16, W11).
Migration `1798300000000-inference-names`. Contract:
[INFERENCE.md](INFERENCE.md).

- **Decision (2026-12-16, owner):** L036 left out people and unrecognized
  businesses. The owner, told that names on the free tier may be used and read
  by Google, chose to have them asked about.
- **A switch, off by default,** per profile and taken back like the free tier's
  permission, which it needs there. It is a data class of its own (`names`), so
  the policy is checked again before every batch.
- **The server still decides the name** from its own bank records. Amounts,
  dates and notes stay out.
- **Own transfers matched by the server stay out:** they are no spending. One it
  did not match is asked about, and the prompt asks for no category.

### L042 — One standard set of categories, applied by the owner

**Status:** implemented on `claude/w11-standard-categories` (2026-12-16, W11).
Contract: [CATEGORIZATION.md](CATEGORIZATION.md#the-standard-set).

- **Decision (2026-12-16, owner):** categories should be a stable set to build
  on, which the owner oversees, rather than a growing list.
- **They are ordinary categories.** The set is a list in code
  (`shared/categorization/standard-set.ts`) that fills the budget's own
  categories. Their IDs already survive a rename, so there is no second store,
  no marker on a category and no schema change.
- **Nothing is applied by itself.** The app suggests a destination by name; the
  owner changes it, leaves entries out, and applies. AI plays no part, and still
  picks only from the budget's categories.
- **A category is taken over or merged, never copied,** so history, rules and
  budgeted amounts follow, in one change with one undo. Spending and income are
  never mixed, and Starting Balances is never offered.
- **Not chosen:** locking the list. Adding a category in Budget still works.

### L043 — A merchant's saved category is its payee's rule

**Status:** implemented on `claude/w3-saved-mapping` (2026-12-16, W3).
Contract: [CATEGORIZATION.md](CATEGORIZATION.md#saved-categories).

- **Decision (2026-12-16, owner):** a category, once settled for a merchant, is
  saved so that it is not asked about again. How it is saved was chosen here.
- **It is the rule category learning already makes** (`setCategoryRule`), on the
  payee (L045). There is no second store and no schema change.
- **Only the owner's own choices make one.** A decision in Review's feedback
  file is marked `seen` when a suggestion was accepted on screen. One applied
  by Categorize (L040) is not, so an AI's answer never becomes a rule unseen.
- **Amends W3.1,** where the queue never made rules. The feedback file lists the
  rules each batch changed (`savedRules`), so that Undo covers them.
- **Not chosen:** saving after one choice. One visit to a shop that sells
  everything would then decide all the next ones.

### L044 — The owner may have arrivals categorized with no press

**Status:** implemented on `claude/w11-auto-categorize` (2026-12-16, W11).
Contract: [CATEGORIZATION.md](CATEGORIZATION.md#categorizing-automatically).

- **Decision (2026-12-16, owner):** a setting to categorize by AI by default. It
  reverses what L040 rejected, for who turns it on. How it works was chosen
  here.
- **A switch, off by default,** kept with the budget (the synced preference
  `auto-categorize`), since it is the budget that changes.
- **Arrivals only, once.** The device whose bank sync added rows categorizes
  those rows (`LedgerSyncResult.addedIds`) and no others. So turning it on
  changes nothing already there, two devices never do the same rows, and what
  was undone is not done again.
- **Unseen,** as in L040: it never makes a rule. A category already set stays.
- **What it did is in the budget:** each run is a synced preference
  (`auto-categorized:<run>`), written in the same mutation and before the
  categories, so every device lists it in Review and can undo it for 30 days.
  A table would have needed a budget migration for a short-lived list.
- **Undo** takes the category off only where it is still the automatic one. The
  run is not in the app's undo: nobody pressed anything, so Cmd/Ctrl+Z takes
  back what the person did last.
- **Not chosen:** every uncategorized transaction in the background. It would
  work through the backlog unasked, and again after an undo.

### L045 — A merchant is its payee; the bank's names live in its rename rule

**Status:** renames and merges implemented on `claude/payee-names-last`, and
store numbers and search on `claude/tidy-bank-names` (both 2026-12-16).
Names suggested by AI are on `claude/suggest-payee-names`.

- **Decision:** a merchant's identity is its payee ID, resolved through
  `payee_mapping` after a merge. The payee's name is the alias. There is no
  second store of merchants; a saved category for a merchant hangs off the
  payee too.
- **The bank's names** are the `imported_payee` values of the payee's rename
  rule (stage `pre`, `oneOf`, one action that sets the payee). Rules sync, work
  offline, can be read and edited under Rules, and undo with the change.
- **Contract:** renaming a payee (`payees-batch-change`) or merging it
  (`payees-merge`) adds its old name to that rule, in the same Undo. Only a name
  found as a transaction's `imported_payee` is added, and not one that another
  rename rule already has. `payees-merge` takes `keepBankNames: false` where the
  person is asked instead.
- **`imported_payee` is never changed.** For a business Plaid recognized it is
  Plaid's merchant name; the statement text stays in the server's records.
- **Rejected:** a table of aliases. It would need its own sync, undo and screen,
  and would disagree with rules people already have.

### L046 — New payees get a tidied name, unless turned off

- **Decision (2026-12-16, owner):** a new payee's name is tidied as it arrives,
  with a setting to turn that off. The setting is the synced preference
  `tidy-bank-names` (on unless it is `'false'`), on the Payees page.
- **What is cut** (`shared/bank-names.ts`): a card reader's mark ("SQ *"), store
  and phone numbers, and order codes. Cities stay, and so does any name where
  the number may be all that tells two payees apart: checks, transfers,
  accounts, loans and payment apps.
- **Existing payees** are tidied too since L056. `imported_payee` keeps the
  bank's name.
- **Names the rules cannot work out** (2026-12-16, owner) are suggested by AI
  when asked, and applied as L045 renames once accepted
  ([INFERENCE.md](INFERENCE.md#what-suggest-names-sends)).
- **Finding the payee** (`server/payees/bank-names.ts`), first match wins: the
  very name in a rename rule; a payee called that; a rename rule whose name is
  the same once tidied, unless two payees claim it; a payee called the tidied
  name. The third holds with the setting off too, so a payee the owner renamed
  covers stores not seen before. Other rules still run afterwards.
- **Scope:** bank syncs, imported files and wallet rows. Rows added through the
  API are not tidied, but do find a renamed payee.
- **Category rules:** after a merge one automatic "payee is X, set the category"
  rule is left: that of the payee merged into, else the first of the others.

### L056 — Payees that were there already are tidied too

**Status:** implemented on `claude/payee-names-rename-all-fb2c69` (2026-12-17,
W3). Amends L046, which left existing payees alone.

- **Why:** the owner expected names to be tidied without asking. L046 covered
  only payees made after it, and Suggest names asks nothing until pressed.
- **When** (`server/payees/automatic-names.ts`): once the budget has synced on
  opening, and when the setting is turned on. After the sync, or an old name
  here would replace one given on another device. A read-only key does nothing.
- **Never renamed unasked:** a payee whose name is not what the bank sent, one
  that a rule sets, one dismissed, and one whose tidy name another payee has or
  would get. The last would join two payees, so it takes a press of Rename all.
- **No rename rule is made.** Imports find a tidied payee as they do a new one,
  and a rule would say that the owner named it, so AI would never be asked.
- **Undo:** each run is a synced preference (`tidied-payees:<run>`). The Payees
  page takes back, for 30 days, what still has the tidy name. A payee in any run
  is not tidied again, so what was undone stays so.
- **Rename all** asks AI, uses every name, tidies the rest if the setting is on,
  and joins payees that share a name, in one Undo.
- **Not chosen:** asking AI in the background. It would send names without a
  press; that is the owner's to decide.

### L051 — An assistant reads with a key the server holds to reading

- **Decision (2026-12-16, owner):** an assistant gets a read-only key, made and
  removed in Settings, never a login. Contract:
  [ASSISTANT_ACCESS.md](ASSISTANT_ACCESS.md).
- **Enforced by the server, not the tools.** A key lives in `read_keys`
  (migration `1798400000000-read-keys`), apart from sessions. `validateSession`
  accepts it only for the routes in `READ_KEY_ROUTES`, so a new route refuses it
  until someone lists it, and `/sync/sync` takes it only without changes.
- **The client keeps to reading too** (`server/read-only.ts`): loot-core posts
  due payments and moves schedules on as it syncs, so a reader with a login
  changes the budget. With a key it makes no change.
- **Not limited to totals:** budgets are files, and the server cannot open an
  encrypted one, so a key opens whole budgets. Sending less is for the tools
  built on it.
- **Figures no budget holds** come from four reads on the list: the bank
  accounts, the portfolio overview and holdings, and `/plaid/freshness`, made for
  this, which gives a connection's name, state and last refresh only.
- **Assistants ask questions, not queries** (`shared/ask/`). The CLI offers them
  as `actual ask` and over stdio to Claude (`actual mcp`). Totals by default;
  single transactions only when the person starts it with `--rows`. The protocol
  is written out in `packages/cli/src/ask/mcp.ts` rather than taken from the MCP
  SDK, which brings a web server for the few messages needed.
- **Out of reach:** bank sign-ins and records, AI, alerts, backups, settings,
  and the account's email.

### L053 — AI may suggest a new category, only from the standard set

- **Decision (2026-12-16, owner asked for it):** when none of the owner's
  categories fits, a model may name one of the standard set that the budget
  lacks. It cannot make up a name.
- **Why:** the owner wants one short, stable list. Free names would give a new
  near-duplicate with every model and every run.
- **Contract:** the app sends the names (`addable`), the server accepts no other,
  and the category is created only when the person presses Add. Automatic
  categorizing never creates one. A declined one is kept in this device's
  review feedback.

### L052 — A figure the app shows is worked out where a reader can reach it

- **Decision (2026-12-16):** net worth, its movement and make-up, and the budget
  over time are calculated in loot-core (`shared/wealth/`,
  `shared/budget-over-time.ts`), not in the app's screens. An assistant or the
  command line then gives the app's figures by running the app's code, not a
  copy of it.
- **Contract:** these modules are pure. Which rows count is decided beside them
  in `shared/wealth/readLedger.ts`, which is handed a way to ask the open
  budget. Labels, colors and caching stay in the app.

### L054 — A bill counts against the budget when money leaves its accounts

- **Decision (2026-12-17):** the Budget page takes the month's scheduled payments
  off the budget before saying how the month stands.
  `shared/budget-month-line.ts` decides which (`isSpendingDue`): those not paid
  yet, from an account in the budget, to anywhere outside it. So a loan or
  savings account outside the budget counts, and a card inside it does not.
- **Contract:** spending by day follows the budget sheet's own rule (categorized,
  on a budget account, hidden categories only in an envelope budget), so the line
  ends on the total the table shows.
- **A bill's category is derived, never stored** (`shared/schedule-category.ts`):
  the one its schedule's rule sets, or else its last categorized payment's. A
  payment split between several has none. Bills without one are named apart, not
  guessed.

### L057 — A suggested budget is calculated, and writes nothing until confirmed

- **Decision (2026-12-17, owner chose the amount and the one month):** a usual
  month without one-offs, plus 10%, rounded up to the next 5. What is the same
  every month, and bills, get no room. With fewer than three full months there is
  no "usual": amounts are what was spent, and only scheduled payments are ticked.
- **Contract:** `shared/suggested-budget/` in loot-core is pure and is handed its
  rows; `queries.ts` beside it says which rows count. Full months only. A month
  an account starts in, and the running one, never count. Nothing is sent to an
  AI or stored.
- **Writing:** `budget/set-amounts` takes each amount with what the category had
  when it was shown (`was`). If any differs, or a category is gone, it writes
  nothing and says so. Otherwise all of it is one change to undo.
- **A schedule's category** comes from `shared/schedule-category.ts`. Only here,
  a schedule with no categorized payment yet takes its payee's last category, so
  a new bill is suggested in its first month. Without any, it is listed, never
  guessed.
- **Rejected:** goal templates, which write notes and budget again each month,
  and the averages in the same menu, which count part months and one-offs.

### L059 — A log line holds only fields that were listed for it

- **Decision (2026-12-16, owner asked for the track):** the sync server logs
  events, not sentences: requests, jobs, bank and AI steps, startup and errors,
  in one line each. [LOGS.md](LOGS.md) explains them.
- **Contract:** `logging/events.ts` lists every event and field. Each field
  accepts a closed set or a narrow shape, and anything else is written as `?`.
  An unexpected error is told by its class, code and place, never its message.
  Routes are logged as written in the code, never as asked for. Nothing is sent
  anywhere.
- **The app's part:** `POST /inference/app-report` takes counts and codes about
  a round, checked the same way, and only logs them.
- **Rejected:** removing private text from free-form lines, which fails open.

### L047 — A link from outside the app only shows something

- **Decision (2026-12-16, owner chose links):** `bigmoney://` links open the Mac
  app at a page, a setting, an account or a filled-in search.
- **Contract:** any program or web page can call one, so a link never changes
  data, and a name that is not on the list in `appSearch/appLinks.ts` is
  ignored. [APP_LINKS.md](APP_LINKS.md) has the list.

### L048 — An update keeps the data from before it, for a week

- **Decision (2026-12-16, owner):** every update keeps its pre-update copy of
  the data folder in `data.kept/<time>-<commit>`, and `undo --old-data` puts it
  back. Plain `undo` keeps today's data, and still refuses where the old version
  lacks a migration.
- **Contract:** replacing data is never the default, and never deletes: today's
  data becomes a copy in its turn. The rename of `data.before-update` is still
  the one moment that decides whether a cut-off switch goes on or back.
- **Consequence:** devices send their budget changes again after going back, as
  the sync log is compared, not trusted. What only the server held stays in the
  copy.
- **Rejected:** running down-migrations. Several have none, and one that drops a
  column loses what was in it. Also rejected: keeping each old build, since it
  can be built again from its commit.

### L032 — Wealth is home, computed from the ledger in the client

- **Decision (2026-12-15, owner):** a budget opens on `/wealth`. A start page
  someone chose is kept. The phone tabs are Wealth, Budget, Review and More.
- **Contract:** Wealth is a read model in loot-core's `shared/wealth/`, with its
  screens in `components/wealth/` (moved by L052): ledger totals by
  account and day, joined with the server's account list, connection health and
  portfolio overview. It stores nothing but the synced preference
  `wealth-class-<account id>`, the class chosen for an account kept by hand.
  Without a choice, a name that says so (401k, 403b, IRA, Roth, HSA, brokerage)
  makes one that did not start out owed an investment, unless the name also says
  checking or savings. A
  connected account takes its class from the bank account's type.
- **Unknown values:** a connected account with neither a starting balance nor a
  bank balance is unknown, left out of totals, and counted beside them. An
  account's starting balance is not a change in net worth.
- **A failed read is not an empty answer.** The server's three answers stand
  alone. Without the account list, every account a bank ever filled is unknown,
  and one kept by hand counts. An ended session is a failure too.
- **The budget's total counts once an account has a starting balance**, whatever
  the bank last said: a reading can be behind, as while a payment is on its way
  or after a connection ended. Where the account page's balance check finds a
  difference, "Needs attention" shows both. Without a starting balance, rows
  that agree with the bank count; rows that do not give way to the bank's
  reading if it is at most three days old and its connection works, and are
  unknown otherwise. Such an account counts from the reading's day: its past is
  unknown, never filled in, and its arrival is no change.
- **A bank account linked again counts once, when that is certain.** The server
  decides (`supersededBy`) and sends account IDs only. A third account with the
  same last digits, working or ended, makes it uncertain. Two accounts that ever
  shared a connection, or that the owner told apart, are never certain. The old budget account
  is found by its mapping or by the import IDs its source wrote, and ends on
  the day the new one starts; the hand-over is no change. A likeness that is
  not certain (`maybeSameAs`) merges nothing: both count, and Wealth asks under
  "Needs attention".
- **Not in this contract:** the recorded daily balances (L030) are not read yet.

### L049 — The app keeps trying a server it cannot reach

- **Decision (2026-12-16, owner):** a budget sync that fails because the server
  cannot be reached is tried again by itself: after 5 s, then twice as long each
  time, up to a minute, for as long as the budget is open.
- **Contract:** only an unreachable server is retried. An answer that refuses
  (signed out, reset, wrong key) is never retried, as trying again cannot help.
  An edit's own sync takes the place of a waiting retry.

### L055 — A connected account joins the budget by itself, without a preview

- **Decision (2026-12-17, the owner's):** a connected bank account nobody
  decided about is added to the budget by itself, with 90 days of transactions,
  and the app says so with a way to take it back. One press on the connection's
  row does the same for the accounts that are not certain.
- **The server owns the choice:** "left out" is stored per budget, and `/map`
  with `onlyUndecided` checks it as it maps, so two devices add an account once.
  A choice in one budget of a profile counts in all, so opening a second budget
  fills nothing unasked.
- **Changes W2.3 decision 2** ([plan](../../plans/w2-3-history.md)), which put a
  preview before every first mapping. The preview guards rows already in the
  budget account, and an account made by the press has none. Choosing in the
  Accounts list, an existing account or a new one, still previews.
- **Contract:** the app asks first whenever the budget may already hold the
  account, and never adds one the server says was linked again. It only ever
  makes new accounts, from a start date, never all history.
- **Consequence:** a bank sync reads which accounts exist and are mapped when it
  runs, not from the screen, so an account made a moment ago is included.

### L058 — The app says which budgets are crossed; the server says what is news

- **Decision (2026-12-17, W10.4, [plan](../../plans/budget-alerts.md)):** budget
  alerts are worked out in the app, from the Budget page's own figures, and sent
  to the server as a complete report (`POST /alerts/budget`). The server keeps
  what was told, so several devices, or one opened again, tell a crossing once.
- **Why not the server:** it stores the budget file but does not read it (it may
  be end-to-end encrypted), and a second calculation could disagree with the
  page. This is the exception L023 left open, not a change to it.
- **Accepted limit:** nothing is told while no device has the app open. Bank
  spending does not reach the budget then either.
- **Storage:** nothing new. Alerts, marks and settings use the tables of L023,
  L025 and L026. The names and figures of the categories that crossed, and
  nothing else of the budget, reach the server, sealed.
- **Consequence:** changes to `buildOverTime` or `isSpendingDue` change what is
  told as well as what the page shows.

### L060 — Money owed back is a record beside the transaction, for tracking only

- **Decision (2026-12-17, the owner chose "a repayment record" of three):** a
  transaction can be marked as owed to the owner: who owes it, how much (all of
  it or a share), what has been paid back and how (Venmo unless changed). Only
  money owed _to_ the owner; nothing the owner owes.
- **Storage:** the synced budget table `money_owed` (migration
  `1797508800000_add_money_owed.sql`). Its `id` is the transaction's id, so a
  transaction has one record at most, and marking it again after "Not owed"
  brings the row back. A record whose transaction is deleted is left in the
  table and never listed.
- **Contract:** handlers in `server/money-owed/` (`money-owed-get`, `-list`,
  `-set`, `-repay`, `-delete`), all undoable; the sums and grouping are pure, in
  `shared/money-owed.ts`. Repayments add up in one total with the date of the
  last, so a part payment is not a row of its own.
- **Not money:** balances, net worth, the budget and Review never read it. The
  Accounts filter "Owed to me" matches the transactions with money still owed by
  their ids, as "Needs category" does with the suggested ones.
- **Rejected:** a `#owed` tag in the note (no amounts or people to total), and
  columns on `transactions` (every importer and bank sync writes that table).
  Linking a Venmo payment as the repayment waits until Venmo is connected; W2.2's
  "Pays back…" matching is a separate thing and does not settle these.

### L061 — Equity entered by hand is a source of its own, sealed on the server

- **Decision (2026-12-17, the owner's, [plan](../../plans/carta-equity.md)):**
  stock in a private company (a plan at Carta: options, RSUs, shares owned) is
  entered by hand on the Equity page under Accounts. The server turns it into a
  `SourceBatch` of the `manual-equity` provider and ingests it like any source,
  so the company is an investment account with holdings, in Portfolio, value
  history and Wealth like a brokerage account.
- **What counts:** vested shares at the owner's price per share; options less
  their strike, never below zero. Unvested shares are shown beside the total,
  never in it. The app never values a company: no price, no estimate is ever
  suggested.
- **Storage:** `src/equity/` owns three tables in `account.sqlite`
  (`equity_companies`, `equity_grants`, `equity_documents`), scoped to a
  financial profile and removed with it. Every payload, and every document's
  name and bytes, is sealed with the vault key (`PLAID_ENCRYPTION_KEY`), its
  context bound to the profile and row. They are in whole-server backups and
  never in the budget file or the log.
- **Documents:** a grant keeps up to 10 files of at most 10 MB, PDF, PNG or
  JPEG, checked by their first bytes. They are kept and given back, never read:
  no model or other service sees them.
- **Versions:** a batch's version is the company's revision × 1,000,000 plus
  the UTC day, so a new vest day is a new version without a job. The server
  refreshes equity whenever a profile's financial store is opened and skips a
  company whose version it already ingested.
- **Staleness:** holdings whose securities all have the subtype
  `private company` are never marked as an old price; the estimate's date is
  shown instead. The rule is generic (`financial/portfolio/overview.ts`), not
  equity's.
- **Budget:** a company added on the Equity page goes into the open budget at
  once, off budget, through `financial-account-map-new` with `onlyUndecided`
  (the person made it here, so L055's automatic add is not waited for). In
  another budget the page says it is not there, with a button to add it.
- **Consequence:** removing a company deletes its grants and documents and
  leaves its account holding nothing, as a removed bank account does.

### L062 — Every category applied unseen is listed, with why

**Status:** implemented on `claude/correct-applied-categories` (2026-12-17, W3).
Contract: [CATEGORIZATION.md](CATEGORIZATION.md#categorized-for-you).

- **Decision (2026-12-17, owner):** go through categorization attempts one at a
  time and correct them, in one list in Review. A correction counts as a choice
  toward the payee's saved category (L043).
- **One record:** L044's run record (`auto-categorized:<run>`, a synced
  preference) now also holds runs of Categorize and Categorize all (from Review
  and Accounts) and of saved categories applied as bank transactions arrived,
  with `kind` (`automatic`, `categorize`, `saved`) and, per transaction, the
  category with its source (`ai`, `correction`, `rule`) and the AI's model.
  Records without them still read, as `automatic` with no reason. A transaction
  in two runs is listed once, by the newest.
- **Saved categories** are found when `categorization-arrivals` runs after a
  bank sync: an arrival whose category is what the owner's rules set now. The
  rules are run on it without its category, so an existing category is not
  taken for a rule's.
- **Looks right** rewrites the run without the transaction, so every device
  drops it. It is not a choice and saves nothing.
- **Change** takes the applied category off (L044's undo, only if it is still
  the applied one), then approves the new one as an explicit choice, so L043
  applies. It is two writes, not one batch: if the second fails, the
  transaction waits in the queue uncategorized.
- **Not chosen:** the device's review journal, which holds the same reasons but
  does not sync; and a table, which would need a budget migration for a list
  kept 30 days.

### L063 — Property is a Wealth class of accounts kept by hand

**Status:** implemented on `claude/stoic-franklin-ff55c9` (2026-12-18).
Plan: [property-value](../../plans/property-value.md).

- **Decision (2026-12-18, owner):** property they own (a home, a rental, land)
  is an off-budget account kept by hand, as the demo's "House Asset" already
  was, shown in a **Property** group of its own under Assets. The owner chose
  this small upgrade over a sealed server source like equity (L061) and over a
  property record with its own page. Rent income and expenses wait.
- **Class:** `property` joins L032's classes, between Investments and Other.
  The owner's choice from the "by hand" label wins; without one, an off-budget
  account that started with money and whose name says house, home, condo,
  apartment, townhouse, property, real estate, land or rental is property
  (not checking or savings). On budget such a name stays cash. It reaches
  every view that groups by class: Wealth, its composition (Teal,
  `chartSeries3`), the Accounts list and `/accounts/property`, and Ask.
- **Value:** Update value (on the balance sheet row and in Needs attention,
  for property and other assets kept by hand) writes one cleared row for the
  difference between the estimate and what the account held on the chosen
  day, notes "Estimated value", no payee and no rules run. The history before
  that day keeps the old value; no row is written when nothing changed.
- **Purchase:** what was paid and when is a synced preference
  `property-purchase-<account id>` (JSON, cents, date optional), shown as the
  gain since then in the dialog. It stores nothing else.
- **Not chosen:** a linked mortgage (net worth already subtracts the loan),
  Portfolio, documents.

### L064 — One-offs and moved money live outside the month

**Status:** implemented (contract 2026-12-19, tracks T1–T5 by 2026-12-21) by
[w9-3-budget-setup](../../plans/w9-3-budget-setup.md).

- **Decision (2026-12-19, owner: "Go for budget onboarding", taking the
  design's recommendations; each can still be changed):**
  - **D1:** a one-off lives in a category of its own, in a category group kept
    **outside the month**. Rejected: a record beside the transaction (the
    budget's own figures would still count it) and a `#one-off` tag (L060's
    reasons).
  - **D2:** money moved to the person's own off-budget accounts is never
    spending: a "Moved to investments" category in the same group.
  - **D3:** one "One-offs" category, not one per kind or per budget group.
  - **D4:** setup reads 12 full months; a usual month comes from the last 6.
  - **D5:** L057's figure stays (a usual month without one-offs, +10%); the
    median and the range are shown beside it as facts.
  - **D6:** a payment confirmed as yearly becomes a yearly schedule.
  - **D7:** past payments sorted as one-offs or moved money keep their category
    and are only remembered as sorted. Moving them into the group is an option
    the person turns on and confirms (`SetupPlan.moveExisting`).
- **Storage:** two synced preferences, no migration.
  `budget-outside-month-groups` is a JSON array of group ids;
  `budget-sorted-spending` is a JSON object of transaction id to
  `SpendingKind` (`usual`, `yearly`, `oneOff`, `moved`). Both are read and
  written only through `#shared/outside-month`, which drops what it cannot
  read.
- **Who reads it:** a suggestion, budget alerts, "Where it went" and the month
  line leave out a group outside the month and any sorted payment that is not
  `usual`. The one-offs tally (`/budget/one-offs`) counts both. Actual's own
  budget cells are not changed: a category outside the month is budgeted like
  any other, and its spending is paid from what the person has.
- **Contract:** types in `shared/suggested-budget/models.ts` (`SortItem`,
  `SortChoice`, `YearlyCost`, `SetupPlan`, `SetupResult`). The handler
  `budget/setup` writes a plan as one undoable change and, like
  `budget/set-amounts`, writes nothing if an amount differs from what was seen.
  Routes: `/budget/setup` and `/budget/one-offs`, which open `/budget` until
  built.
- **Analysis (T1):** `findSortItems` in `shared/suggested-budget/classify.ts`
  returns the `SortItem`s of the last 12 full months. `suggestBudget` takes
  `window` (3, 6 or 12; 6 by default), `lookBack`, `sorted` and
  `outsideGroups`. `usual` adds `median`, `p25` and `p75`, and
  `HistoryTransaction` adds `isToOffBudget`. A transfer off budget is left out
  unless it is sorted or counted `usual`. A month that stood out is sorted
  under `seasonalMonthId(category, month)`, not a transaction id: `yearly`
  spreads what it had above the other months and moves nothing.
- **Never silent:** a payment is sorted only by the person's choice. A
  suggestion is shown as one, never applied unseen.
- **Readers (T4, 2026-12-19):** `shared/one-offs.ts` gives what a month
  leaves out; "Where it went" shows it as one "Outside the month" row so the
  rows still add up. In the tally, a payment is moved money when it is sorted
  `moved` or is a transfer; sorted `yearly` payments leave the month but are
  not tallied.
- **After setup (T5, 2026-12-21):** `findNewPayments` (`classify.ts`) gives the
  Review lane the `farAboveUsual` and `offBudgetTransfer` items of the last 30
  days, the running month's too (held against the full months, never they to
  it), that have no answer and do not repeat an earlier payment to the same
  payee. `budget/sort-payment` writes one answer as one
  undoable change. A payment moved outside the month is **not** also recorded in
  `budget-sorted-spending`: its category says it, so moving it back by hand
  puts it back in the month. A dismissed suggestion leaves the payment unsorted
  and its id in a third synced preference, `budget-dismissed-spending` (a JSON
  array), so it is asked about once on every device. "Fill the month" reads the
  first two preferences, and its "Count it" writes `usual` through
  `budget/remember-spending`.
- **The app reads these preferences again whenever the `preferences` table
  changes** (`sync-events.ts`), since handlers and Undo write them too. Before
  T5 the page kept the old value until the budget was reopened.

### L065 — Market data is public, kept once per server, fetched with a profile's own key

**Status:** implemented on `claude/market-data-tiingo` (2026-12-20, W5.8),
server, loot-core handlers and the key setting; the search screen, security
page and watchlists follow. Migration `1798700000000-market-data`. Contract:
[MARKET_DATA.md](MARKET_DATA.md).

- **Decision (owner, 2026-12-20):** Tiingo's free tier is the primary source of
  search, quotes and daily history for US stocks, ETFs and mutual funds; Alpha
  Vantage is a fallback for search and quotes only.
- **Storage is not profile-scoped.** `market_instruments`, `market_quotes` and
  `market_daily_bars` hold public prices, once for the server, keyed by ticker
  (and source and day for bars), never by a Plaid `security_id`. Nothing says
  who asked for a ticker: there is no lookup log. The only trace is that a
  ticker is stored at all and when a provider was last asked about it.
- **Keys are per profile and sealed**, in `profile_secrets`
  (`CONNECTOR_SECRETS.marketdata`: `tiingo_apiKey`, `alphavantage_apiKey`),
  like connector secrets (L010). A profile without a key gets nothing, never
  another profile's. Requests by different profiles for the same ticker share
  one request and one stored copy.
- **Provider bars are their own source.** They never write
  `portfolio_close_prices` (L033), so a broker's close stays what the broker
  said. Held securities are matched to tickers by ticker and type (L034); a
  ticker stored as another kind of security is left alone.
- **History:** the whole history once (from the ticker's first day), then only
  the days after the last stored one; a split or dividend among new days reads
  the whole history again, because every adjusted close before it changes.
  Prices are exact decimal text, read from the decimal a provider printed.
- **Limits** are kept in memory per profile and provider, under the free tiers
  (Tiingo 50 an hour, 1,000 a day, 500 tickers a month; Alpha Vantage 5 a
  minute, 25 a day), so the provider never has to refuse. A 429 pauses that key
  for as long as the provider said. The monthly count is seeded at start from
  the tickers the server asked about this month.
- **Nightly job** `market-data.refresh` (L007), one schedule per profile with a
  Tiingo key, at 01:30 New York time. Holdings with no history moved to the
  `market-data.backfill` job (L066).

Rejected:

- Profile-scoped price tables: the same public prices once per person, and a
  per-person record of what each looked up.
- A server-wide key: keys belong to a profile, and Tiingo's free terms are for
  one person's own use.
- Writing provider closes into `portfolio_close_prices`: a broker's price and a
  data vendor's would be mixed with no way to tell them apart.
- Alpha Vantage history: 25 requests a day cannot backfill and keep up many
  tickers, and two sources of bars would need reconciling.

### L066 — Stored price history is queried from storage, also by read-only keys

**Status:** implemented on `claude/market-history-query` (2026-12-20, W5.8).
Contract: [MARKET_DATA.md](MARKET_DATA.md#querying),
[ASSISTANT_ACCESS.md](ASSISTANT_ACCESS.md#market-prices).

- **Decision (owner asked, 2026-12-20):** daily history should be easy to query
  once a Tiingo key is saved. One route answers both the chart and a query:
  `POST /market-data/history` grew `from`, `to`, `interval` (daily, weekly,
  monthly) and `refresh`, and answers with the missing trading days and
  figures worked out from the stored daily bars. No parallel route.
- **Figures live in the server's pure `market-data/query.ts`:** resampling,
  missing days (standing holidays plus one-off closings since 1994) and the
  summary. Prices stay exact; only percents are numbers, rounded to two
  places. Callers (CLI, `shared/ask/market.ts`) show them, never redo them.
- **Read-only keys read market data without fetching** (extends L051).
  `POST /market-data/search` and `/history` are in `READ_KEY_ROUTES`; with a
  key the router never asks a provider (`res.locals.read_only`), so the call
  changes nothing and spends none of the profile's allowance. Search then looks
  only through stored tickers. Settings and quotes stay shut to keys: a quote
  stores what it fetches. A profile still needs a saved key to read, as L065
  says a profile without one gets nothing.
- **Backfill of holdings is its own job,** `market-data.backfill`, keyed per
  profile so enqueues coalesce. It is queued when a Tiingo key is saved, at
  every start and each night by the refresh. At most 20 tickers a run (40 of
  Tiingo's 50 requests an hour), then a retry an hour later with the rest,
  so the person always has room to look things up. A limit makes it wait as
  long as the limit says. The refresh now covers stored tickers only.

Rejected:

- Letting a read key fetch a missing ticker: a read key changes nothing (L051),
  and it would spend the profile's free allowance from outside the app.
- Field selection on the route: every bar carries all six fields; the CLI
  picks columns. A partial bar type would split the chart's contract.
- One request for several tickers: callers ask once per ticker, so the answer
  keeps one shape.

### L067 — A position's cost carries its source; a derived cost is worked out on read

**Status:** implemented on `claude/derived-cost-basis` (2026-12-20, W5.3 first
slice). Contract:
[FINANCIAL_DATA.md](FINANCIAL_DATA.md#cost-from-trades),
`PortfolioBasis` in `loot-core/src/types/models/portfolio.ts`.

- **Decision (owner asked, 2026-12-20):** where the broker sends no cost (many
  Fidelity holdings through Plaid), work it out from the investment activity
  Big Money already stores, not from a CSV the owner exports.
- **Pure and on read.** `financial/portfolio/derived-basis.ts` replays the
  stored activity into FIFO lots each time a read model is built; nothing new
  is stored, no migration. The stored snapshot keeps the broker's figures as
  sent, so a later broker cost, or a corrected record, changes the answer on
  the next read with nothing to clear.
- **The broker always wins.** A position's own cost, then its tax lots', then
  the derived cost. The derived one is used only when the records explain
  every share held, exactly at 18 decimals, and activity was read through the
  snapshot with none refused (`coversPeriod`). Shares the records do not
  explain are the oldest lot and have no cost: a partial result, never $0.
- **Every cost says where it is from.** `PortfolioHolding.basis` (`broker`,
  `derived`, `partial`, `unknown` with a reason) beside the unchanged
  `costBasis`, which holds a whole derived cost and stays null for a partial
  one, so existing callers keep "null is unknown". Accounts and totals count
  `derivedBasis` and `partialBasis`; lots carry `isDerived`.

Rejected:

- Storing derived lots: they would have to be invalidated on every activity
  change, a removed-at-source flag or a relink; a replay is cheap at personal
  scale.
- A share-count tolerance (as `checkpoints.ts` uses for day change): a cost
  that is a little wrong would be shown as known.
- Average cost instead of FIFO: the roadmap names FIFO, and lots keep the
  dates later term splits need.

### L068 — Plaid's computed figures are rounded to the cent; a holding's charts read market data

**Status:** implemented on `claude/cost-and-live-charts` (2026-12-22, W5.3 and
W5.8). Contracts: [FINANCIAL_DATA.md](FINANCIAL_DATA.md) (Plaid's numbers),
[MARKET_DATA.md](MARKET_DATA.md#screens-that-use-it),
`PortfolioHoldingDetail.activityCoverage` in
`loot-core/src/types/models/portfolio.ts`.

- **Computed figures in the minor unit.** `plaid/normalize.ts` rounds a
  holding's value, its cost basis and each lot's cost basis to the currency's
  minor unit, half away from zero, from the printed decimal. Before, it kept
  finer digits (the earlier rule for portfolio money), which no reader used: every
  total, gain, average and derived cost compares the money's scale with the
  account's, so a cost of `4417.3245` read as unknown; and one with float noise
  was dropped. Activity amounts and fees keep their exact digits, as before.
- **No migration.** The snapshot digest covers the rounded figures, so the
  next refresh (which raises the Plaid revision) writes a new snapshot.
- **A holding's charts read market data on the client.** The price chart and
  the value worked back through the trades join two read models in pure
  functions (`marketPrices.ts`, `marketValue.ts`); the financial module does
  not read market storage (L065 keeps it public and apart). The holding detail
  carries each account's activity coverage, so the client knows from when the
  trades are complete.
- **A fixture for development and e2e.** `MARKET_DATA_FIXTURE=1`, honored only
  where fixture data is allowed, answers for Tiingo with the demo's invented
  prices; it is imported on first use, so a deployment never loads it.

Rejected:

- Rounding at every reader instead: the scale check is in several places
  (valuation, holding lots, derived cost, the client's sums), and any new
  reader would repeat the bug.
- Working the value back on the server: it would make the financial module
  read market-data storage, which L065 keeps per server and apart from
  profile data.
- Backfilling the portfolio page's value from every holding in this change:
  it needs a history request per holding on each visit; left for later.

### L069 — Intraday prices are kept in memory only; any ticker has a page

**Status:** implemented on `claude/stock-search-intraday` (2026-12-23, W5.8).
Contract: [MARKET_DATA.md](MARKET_DATA.md#intraday), `MarketIntraday` in
`loot-core/src/types/models/market-data.ts`.

- **Decision (owner asked, 2026-12-23):** look up tickers that are not held,
  and give the price charts shorter ranges. Stocks and ETFs get 1D and 5D
  (five trading sessions, not a calendar week) from Tiingo's IEX feed;
  mutual funds, priced once a day, get neither.
- **A route of its own, `POST /market-data/intraday`,** not a range of
  `/history`: intraday bars are not daily bars (a time, no adjusted close, no
  missing-day calendar), and they are not stored, so the history's contract
  (stored days, `missingDays`, `summary`) would not hold for them.
- **Not stored.** One request at five minutes over the last ten calendar days
  serves both ranges; the bars are kept in memory for the whole server (public
  prices, as L065), five minutes while trading and an hour after the close, at
  most 200 tickers. A restart forgets them. No migration.
- **A plan refusal is its own failure.** A 403 on the intraday endpoint is
  `PLAN_REFUSED`, classified in the Tiingo adapter, since the same key reads
  daily prices. It is not retryable; the profile's key is not asked for
  intraday bars again for six hours. A 401 stays `KEY_REFUSED`.
- **Not open to read-only keys** (L051, L066): nothing is stored to read, so
  every answer may spend the profile's allowance.
- **A security's page reads only market data and the holdings read model.**
  "You hold this" matches a holding by ticker and kind (L034) on the client;
  the financial module still does not read market storage (L068).
- **The portfolio's day is added up on the client** (2026-12-24), from one
  intraday answer per ticker and the holdings read model, for the same reason:
  no server module reads both. `maxAgeMinutes` keeps it inside the hourly limit.

Rejected:

- Storing intraday bars in a table: they age in minutes, the daily store is
  the long-term record, and the free plan may not answer them at all.
- Asking 5-minute and 30-minute bars separately: two requests where one
  serves both, out of 50 an hour.
- A 1W calendar range: a holiday week would draw four sessions under a name
  that says a week.

### L070 — Watchlists are the profile's, sealed; prices and "held" are read, never stored

**Status:** implemented on `claude/watchlists` (2026-12-24, W5). Migration
`1798800000000-watchlists`. Contract:
[FINANCIAL_DATA.md](FINANCIAL_DATA.md#watchlists), `Watchlist` in
`loot-core/src/types/models/watchlist.ts`.

- **Decision (owner, approved plan):** several named lists at
  `/portfolio/watchlists`, each a sortable table of ticker, price, day
  change, distance to a target, whether it is held and a note or thesis; a
  star on the security page; a phone layout. No alerts and no trade log yet.
- **A module of its own, `src/watchlists/`,** mounted at `/watchlists`, in
  the usual layers (models, schema and migration, repository, service,
  router). It reads neither `financial/` nor `market-data/` storage: market
  data stays public and profile-free (L065), and the financial module still
  does not read market storage (L068).
- **Owned by the profile and sealed.** Every row is keyed by `profile_id`
  and every query names it. A list's name and each item, its ticker
  included, are sealed with the vault key (`PLAID_ENCRYPTION_KEY`, as alerts
  are, so no bank is needed), bound to the profile, the kind of record and
  its ID. A ticker in the clear would be a record of what a person watches,
  which L065 keeps out of the market tables. IDs and times stay clear.
- **Prices, day change, the distance to a target and "held" are worked out
  on each read, on the client,** from market data's quotes and the
  portfolio's holdings read model, by ticker and kind (L034), as the security
  page does (L069). The holdings read model needs the open budget, which the
  server's watchlist routes do not have. Nothing derived is stored, so
  nothing goes stale.
- **A target is exact money:** `below` or `above`, minor units of US dollars
  through `financial/money.ts`, at least cents and at most four places.
  Stored now so price alerts (W10) can read it later.
- **A ticker is once a list,** and adding it again returns the item
  unchanged; removing what is gone succeeds, so a retried click converges.
- **Read-only keys list watchlists** (`POST /watchlists/list` in
  `READ_KEY_ROUTES`; it changes nothing). `actual market watchlist` reads
  it. Claude's questions (MCP) do not: a note is personal text, and the
  question layer's privacy choices would need a new class for it.

Rejected:

- Storing quotes or a "held" flag with an item: stale the next minute, and it
  would join profile data to market storage.
- Matching by FIGI: market instruments carry none; ticker and kind is the
  rule the backfill and the security page already use.
- Sealing only the note: the ticker list itself says what a person follows.
- Working out "held" on the server: the portfolio read model is built for a
  budget, and the watchlist routes take none.

### L071 — The trade log is the profile's, sealed whole; fills come later from activity

**Status:** implemented on `claude/trade-log` (2026-12-24, W5, plan step 7).
Migration `1798900000000-trade-orders`. Contract:
[FINANCIAL_DATA.md](FINANCIAL_DATA.md#trade-log), `TradeOrder` in
`loot-core/src/types/models/trade-order.ts`.

- **Decision (owner, approved plan):** "Log orders by hand in Big Money, and
  let it mark them filled when the matching buy or sell arrives from Plaid.
  Big Money never places orders." This step is the log; matching is the
  next. No options.
- **A module of its own, `src/trade-orders/`,** mounted at `/trade-orders`,
  in the usual layers (models, schema and migration, repository, service,
  router). Like watchlists (L070) it reads neither `financial/` nor
  `market-data/` storage.
- **One sealed payload an order.** The whole order, ticker and account
  included, is sealed with the vault key, bound to the profile, the kind and
  the ID: what a person trades, where and why is theirs, and a ticker in the
  clear would say what they hold. Only the ID and the time it was logged are
  clear. At personal scale every read unseals the profile's orders and
  filters in memory, so no column is needed to query by.
- **The account is kept as given,** a portfolio account's `accountId`,
  without a check against financial storage: that would join this module to
  `financial/`, and the matching step will join them on purpose. A form only
  offers the portfolio's accounts; one unlinked later shows as such.
- **The order type is a union with exactly its prices** (`TradeOrderPricing`),
  and a size is shares or dollars (`TradeOrderSize`), so a limit order with
  no limit, or a market order with one, cannot be stored. The form's flat
  `TradeOrderDraft` is parsed into these at the router. Money is exact minor
  units through `financial/money.ts`; shares are `{units, scale}`.
- **Status by hand is four of seven.** `planned`, `placed`, `cancelled` and
  `rejected` are the person's; `partially-filled` and `filled` are a fill's,
  and an order in one keeps it on a hand edit. `expired` is for the matching
  step to set when the broker's records say so. `fillActivityIds` is stored,
  empty, so matching only fills it in.
- **"Likely expired" is derived on read** in the service (pure
  `isLikelyExpired`, New York's session close and trading days from
  `financial/portfolio/trading-days.ts`), so it is right whenever the log is
  read and nothing has to flip it.
- **Read-only keys list orders** (`POST /trade-orders/list`; it changes
  nothing); `actual market orders` reads it. Claude's questions (MCP) do not,
  as for watchlists: rationale and notes are personal text.

Rejected:

- Sealing only the rationale, notes and order number: the ticker, side and
  size are as personal, and the matching step can unseal what it compares.
- Storing "expired" when a day passes: a job to flip it, and a guess stored
  as a fact; the broker's own record is what should set it.
- Checking the account against `financial_accounts`: a second module's
  storage read for a check the form already makes.
- Placing or sending orders: out of scope by the owner's decision.

### L072 — A position takes a newer close kept for it; the broker's figures are checked at its own price

**Status:** implemented on `claude/fix-holding-price` (2026-12-24, W5.1 fix).
Contract: [FINANCIAL_DATA.md](FINANCIAL_DATA.md#day-change).

- **Why (seen live on 1.12.0):** a holding's page showed a price dated a day
  whose kept close, on the same page, was another figure: the broker sent an
  older price under the newer date. Its value and day change were worked out
  from that price.
- **On read, in the financial module.** `atNewestPrice` (pure, in
  `portfolio/day-change.ts`) runs on each latest snapshot's positions in
  `portfolioInputs`. A kept close from the price's trading day or later
  replaces the price and its date; every read model that values a position
  (overview, holdings, account and holding pages, lots) gets it. Nothing is
  stored; the snapshot keeps what the broker sent.
- **The broker's figures are checked as sent.** The position keeps
  `brokerPrice`; a value break and the account total compared with the
  broker's use it (`SnapshotValuation.brokerTotal`), so a newer close does not
  read as a broker that does not add up.

Rejected:

- Market data (Tiingo) for the price: the financial module does not read
  market storage (L065, L068), and the kept closes are the ones the page
  already lists.
- Dating an undated price by the session open: an undated price that differs
  from the close keeps an unknown day, as the day-change rules already say;
  the change here is only for a price with a known day.

### L073 — The app says which bills need the person; a bill that will just be paid is never told

**Status:** implemented on `claude/bill-alerts` (2026-12-27, W10.4). Contract:
[ALERTS.md](ALERTS.md#billattention).

- **Only when it needs attention.** The paying account looks too low for a bill
  due within 3 days, or a bill is more than 3 days late. Chosen by the project's
  coordinator from the recommendation, not yet confirmed by the owner; it can be
  changed.
- **Same split as L058.** The app reads the schedules and reports; the server
  keeps what was told, so several devices tell a bill once. Nothing new is
  stored but alerts, marks and one setting. The names and figures of the bills
  that need the person, and no others, reach the server, sealed.
- **Silence is not proof.** A bill whose bank data is behind is reported as
  unchecked, so its alert neither opens nor ends.
- **Consequence:** changes to `getScheduleMonth` change what is told as well as
  what Expected payments shows.

Rejected:

- A reminder before every bill: most are paid automatically, and an alert that
  needs nothing teaches the person to ignore the next.
- Judging by when the server last collected the bank: the payment may be there
  and not yet in this budget.

### L074 — Held-back bank changes are one alert for a budget, told from Review's own list

**Status:** implemented on `claude/held-back-alert` (2026-12-31, W10.4).
Contract: [ALERTS.md](ALERTS.md#heldattention).

- **One alert, not one for each row.** They are settled in one place, Review,
  and a closed account or a busy month can hold many. The alert is new again
  only when something is held that was never told.
- **Only holds that wait for the person.** One that clears when another device
  syncs, or when a price arrives, needs nothing from them.
- **Same split as L058 and L073.** The app reads the held list and reports; the
  server keeps what was told. Account names, counts and the canonical ids reach
  it, sealed; no payee, amount or date.
- **On by default, with its own switch:** a balance here can differ from the
  bank's until the person acts, and until now only Review, the account's page
  and a message after a sync said so.
- **Consequence:** `isListedHeldReason` and `waitsForPerson` decide together
  what is told; a new held reason needs a place in both.
