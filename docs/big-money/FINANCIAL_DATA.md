# W2 Financial Data Contract

W2.1 supplies the connector-neutral model and durable ingestion module in
`packages/sync-server/src/financial/index.ts`. Clients reach it through the
authenticated `/financial` API (see Financial API); nothing writes to Actual's
ledger automatically yet.
Sources reach it through one adapter interface (see Source Adapters), so a
connector does not implement its own identity, source revision, money
conversion, or pending/posted logic. Plaid is the first adapter and runs after
each Plaid account or transaction sync.

## Module Structure

`models.ts` contains data contracts; `schema.ts` and the migration define storage.
`repository.ts` owns scoped SQL, encryption, and atomic persistence primitives.
`service.ts` owns validation, account mappings, revision/pending decisions, and the
atomic ingestion operations, including `ingestBatch`. `projection.ts` converts
domain records to an Actual ledger plan using only supplied records/accounts.
`money.ts` performs exact calculations. `store.ts` preserves the original
`createFinancialStore` entry point by composing repository and service.
`ingestion.ts` runs a source adapter's batches through the service. The module
has no provider knowledge: each connector's normalization lives beside the
connector (Plaid's in `plaid/normalize.ts`).

`router.ts` is the HTTP transport. Connector and job callers use the public
interface in `index.ts`.

## Financial API

Mounted at `/financial` on the sync server, and available only when Plaid is
configured, because financial records are sealed with the Plaid encryption key.
Without it every route answers 503 `financial-not-configured`. Every route needs
a session (`X-ACTUAL-TOKEN`) and an `X-Actual-File-Id` the user can access; the
store is opened only after both checks pass. Responses are `no-store`.

| Route                              | Body                                 | Returns                         |
| ---------------------------------- | ------------------------------------ | ------------------------------- |
| `POST /financial/accounts`         | `{}`                                 | The budget's financial accounts |
| `POST /financial/accounts/:id/map` | `{actualAccountId, importStartDate}` | The account after mapping       |

`importStartDate` is a calendar day (`YYYY-MM-DD`) or `null` for all history.
Mapping again to the same Actual account changes only the start date; a
different Actual account is refused with 409 `financial-account-already-mapped`.
An account from another budget answers 404, and a malformed body answers 400.

loot-core calls these through the `financial-accounts-get` and
`financial-account-map` handlers (`packages/loot-core/src/server/financial/app.ts`),
which check that the Actual account exists and is open before calling the
server. The ledger plan and acknowledgement routes arrive with the ledger
coordinator that calls them.

## Scope and Storage

Construct `createFinancialStore(database, vault, authorizedFileId)` with the
server's SQLite database and a vault implementing authenticated `seal/open`.
The existing AES-256-GCM vault can be supplied by the caller. The module does not
read Plaid credentials or require Plaid to be enabled. Its migration adds separate
financial tables to Actual's server account database.

The caller must authenticate/authorize a person or job for the budget before
constructing the handle. The module checks that the budget is active and scopes
every query, mapping, and encryption context to that file ID. Budget ownership
currently follows Actual's files; W6 will define independent profiles and sharing.
Do not expose the module through an endpoint accepting an unchecked file ID.

Financial payloads, names, descriptions, and original source documents are
encrypted with context binding. Source IDs, file/account/transaction IDs, versions,
content digests, and ledger mappings are indexed metadata and remain plaintext.
This is server-side encryption, separate from end-to-end budget synchronization.
Data stays on the server until a client explicitly requests/applies a projection.
Existing budget exports do not include these new server records; full backup
must include the server database and the separately protected encryption key.

## Source Adapters

A source implements `SourceAdapter` (`models.ts`): a `read()` that returns one
`SourceBatch` per connection. An adapter only normalizes. It does not resolve
canonical accounts, decide what changed, or write anything.
`runSourceIngestion(store, adapter)` hands each batch to the service's
`ingestBatch` in its own transaction and returns one result per batch:
`{status: "ok", ...summary}` or `{status: "failed", source, reason}`. One
connection's failure does not stop the others, and an adapter that cannot read
returns a single failed result.

A batch carries:

- `source` and a `version` that only increases for that connection and is the
  same when the same source state is read again.
- `accounts`: each source account with its type and explicit currency precision.
- `transactions`: normalized transactions, without a canonical account ID or
  version.
- `coverage`: `{kind: "full"}` when the transactions plus the rejected
  transactions are everything the connection currently holds, so any other
  known transaction has been removed at the source; or
  `{kind: "partial", removed}` when only the listed transactions changed and
  removals are listed explicitly.
- `rejected`: records the adapter could not normalize, each with a reason.

`ingestBatch` registers the accounts, ingests each transaction at the batch
version, and then records removals, all in one transaction. A record the service
refuses (an account whose type changed, an empty name, an impossible date, an
investment account) is rolled back to its own savepoint and added to `rejected`;
the rest of the batch still commits. Transactions on an account that was
rejected or is missing from the batch are rejected too.

Rejected transactions are never treated as removed. A transaction that was
ingested earlier and fails normalization now (for example, its account dropped
out of a refresh) keeps its last good state.

An observation that repeats what the source last said about that transaction,
apart from its version, receipt time, and raw document, is `unchanged` and
writes nothing; a raw payload difference alone is not a change. Removals are
decided after ingestion, so a pending charge replaced by its posted version is
not mistaken for a deletion. A repeated or interrupted run is safe: the batch
either committed or did not. The summary counts created, updated, unchanged,
removed, and ignored (stale or superseded) transactions, and lists every
rejection.

The Plaid adapter is `createPlaidSource` in `packages/sync-server/src/plaid/source.ts`.
It makes no provider request: it reads one Item's stored account and transaction
records in one consistent read, uses the Item's revision as the batch version,
and reports full coverage. Currency precision comes from an explicit table that
holds only USD today; accounts in any other currency, and their transactions,
are rejected with a reason and not stored in the financial module.
`createPlaidIngestion` composes the adapter with the store for an authorized
budget. The Plaid service runs it for the affected Item after every account
refresh, transaction sync, and Link completion.

To add a source, write its adapter beside its connector and pass it to
`runSourceIngestion`. No change to `financial/` should be needed; if one is, the
interface is missing something and should be extended for every source.

## Connector Sequence

The steps below are what the ingestion job does for an adapter, and what a
caller using the store directly must do itself.

1. Define a `Source` with stable `provider` and `connectionId`. Include the
   environment in a connector's connection identity when IDs can overlap across
   Sandbox/Production. A display label or transient access token is not an ID.
2. Register each source account using `registerAccount(source, externalId,
   definition)`. Definitions carry account type and explicit currency precision.
   Repeated registration preserves identity. Use the optional canonical ID only
   after confirming that another source represents the same physical account.
3. Resolve the source account with `resolveAccount(source, sourceAccountId)`.
   Normalize observations using that canonical account's ID and the original
   source account ID. The store validates both against the registered mapping.
4. Assign a stable, nonnegative safe-integer `version` from a monotonically
   increasing source batch sequence. Persist that sequence with W1's checkpoints;
   use the same version on retries. Use `observedAt` for receipt time and retain
   source dates/timezones separately. Cursor strings and wall-clock arrival order
   are not interchangeable with a monotonic source revision.
5. Call `ingest(source, observations)` for the complete batch. Every observation,
   alias, and source-history write commits together or the entire batch rolls back.
   W1 may wrap ingestion and its own source checkpoint in an outer SQLite
   transaction. The module performs no network calls inside the transaction.
6. Review the result and ledger plan before applying it to the local budget.

An observation carries stable external and account identities, version, receipt
time, financial date, optional source datetime, money, description, status,
verification, optional pending predecessor, and original JSON source data.
Adapters remain responsible for preserving pagination, source deletion events,
and authoritative source versions. Removed observations retain the original
account/date/money context and use status `removed`; an unknown deletion requires
backfill/review rather than inventing account or amount data.

`plaidAccount` and `plaidSourceTransaction` in `plaid/normalize.ts` normalize
Plaid account metadata and cash transactions. The latter reverses Plaid's
expense-positive sign and retains the pending predecessor ID. Supply an explicit currency scale. Other connectors use
this same model; Gmail/Venmo and PayPal fixtures do not imply working connectors.
Investment account definitions are supported, but securities activity is excluded
from the cash transaction model and remains in the portfolio product models.

## Identity, Versions, and Financial Meaning

Each source account/transaction alias is scoped by budget, provider, connection,
and external ID. Exact replay has no effect even if the receipt timestamp changes.
A conflicting payload for an existing source version fails the whole batch.
Older source observations remain in encrypted history without replacing current
state. Equal amount/date/description alone never merge two purchases.

A posted transaction with an explicit pending predecessor keeps the canonical
transaction ID and any acknowledged Actual transaction ID. Both source IDs remain
aliases. Late removal of the old pending ID cannot delete the posted transaction.
Posting also works when it arrives before pending history, or after pending
removal in the same source batch. Ambiguous links to independently existing
transactions fail for review.

Money uses a signed integer string plus currency code and decimal scale. Inflows
are positive, outflows negative. Parse decimal strings with `decimalToMoney`;
extra nonzero precision, exponent notation, unsafe integer conversions, and
incompatible currencies fail explicitly. Adapters supply validated precision for
ISO or unofficial currencies. Provider floating-point values must be converted
without manufacturing extra precision. No implicit FX conversion is performed.

`verification` describes usable financial evidence, not a model confidence score.
Use `unverified` for ambiguous emails/requests or incomplete financial evidence.
Pending and unverified observations remain available for review, but cannot become
settled ledger writes or destructive deletion instructions.

## Actual Ledger Projection

After the user/client verifies the target account exists in the selected local
budget, persist its ID and the import start date with `mapAccount`.
Account/transaction mappings are unique within a budget and refuse reassignment
to a different Actual account. Corrections/merge/undo need the explicit
reconciliation workflow planned in W2.2.

`projection(budgetCurrency)` returns an explicit plan:

- `upserts`: Actual-compatible account, financial date, signed amount in Actual's
  hundredths, stable imported ID, original description, and cleared state, plus
  canonical and previously acknowledged Actual IDs.
- `deletions`: verified source tombstones with an acknowledged Actual transaction.
- `excluded`: pending, unverified, unmapped-account, before-import-start (dated
  before the account's start date), currency-mismatch, and precision/overflow
  cases, with reasons. A transaction already written to the ledger and later
  excluded by a new start date is left in place, not deleted.

Canonical integer units are converted to Actual's fixed hundredths only when
exact and safely representable. The caller supplies the budget currency; Actual
transactions do not carry their own FX context.

A client-side coordinator still needs to apply this plan using Actual's existing
mutation/import machinery. It must verify account/transaction membership, use the
stable imported ID to recover from a crash before acknowledgment, apply removals,
and call `acknowledgeProjection` with the resulting Actual transaction ID. Existing
rows use explicit IDs; do not rerun fuzzy import matching on every update.
The plan deliberately omits category, user payee, notes, and transfer fields so
provider refreshes do not overwrite user categorization and reconciliation.
Reimporting raw records without this coordinator is not a completed ledger import.

## Ledger Coordinator (in progress)

The coordinator lives in `packages/loot-core/src/server/financial-sync/`. Built so
far:

- **Pending marker.** Budget transactions carry a `pending` boolean, separate from
  `cleared`. It reuses the `transactions.pending` column that every budget has had
  since migration `1582384163573` and that Actual never read or wrote, so no
  migration is needed and older clients already have the column. It syncs between
  devices like any other transaction field.
- **Decision function.** `decideSync(plan, rows)` is pure: given the ledger plan
  and the budget rows that carry the plan's import IDs (deleted rows included), it
  returns rows to add, bank-field updates, deletions, acknowledgements, and held
  rows with a reason (`locked`, `deleted-by-user`, `missing-row`,
  `duplicate-rows`). The bank owns amount, date, and pending status; posting sets
  `cleared` once. Category, payee, and notes are never compared or changed. A
  reconciled row is never changed or deleted. A row the server has acknowledged
  but this budget lacks is held, not re-added, so an unsynced second device cannot
  cause a duplicate.

The decision function expects each planned row to carry `pending`; the server's
projection still excludes pending rows and has no deletion acknowledgement. Both
are step 1 of the slice 4 plan. The applier, server calls, and interface follow.

## Verification and Remaining Milestones

Automated tests cover bank/card/Venmo/PayPal-shaped observations, exact replay,
raw revision retention, encryption and persistence, budget/source/account isolation,
pending/posting/removal ordering, atomic rollback, stale versions, currency and
precision failures, unique ledger mappings, and schema reversal/cascade.
These are synthetic fixtures, isolated from real user data.

W2.1's internal model/storage contract is implemented. W2.2 remains responsible
for cross-source payment matching, linked transfers/card settlements, wallet
funding, refunds/reimbursements, splits, evidence, and undo. W2.3 remains responsible
for import/backfill previews, reconciliation balances, source replacement, and
history discrepancy review. The full W2 acceptance gate remains open until the
client ledger coordinator and those workflows are exercised end to end.
