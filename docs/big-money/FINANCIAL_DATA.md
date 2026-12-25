# W2 Financial Data Contract

W2.1 supplies the connector-neutral model and durable ingestion module in
`packages/sync-server/src/financial/`. Clients reach it through the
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
`ingestion.ts` runs a source adapter's batches through the service. `transfers/` matches transfers between a profile's
own accounts (see Transfers), with its own models, schema, repository, pure
detection and plan projection, and service. The module
has no provider knowledge: each connector's normalization lives beside the
connector (Plaid's in `plaid/normalize.ts`).

`router.ts` is the HTTP transport. Connector and job callers import the file
that owns what they need through the `#financial/*` subpath (for example
`#financial/store` or `#financial/models`); the module has no `index.ts` barrel.

## Financial API

Mounted at `/financial` on the sync server, and available only when Plaid is
configured, because financial records are sealed with the Plaid encryption key.
Without it every route answers 503 `financial-not-configured`, and with a key
that cannot be read, 503 `financial-invalid-configuration`. Every route needs
a session (`X-ACTUAL-TOKEN`), a financial profile the person is a member of
(their personal profile, or `X-Actual-Profile-Id`), and an `X-Actual-File-Id`
they can access that belongs to that profile; the store is opened only after
these checks pass (see [PROFILES.md](PROFILES.md)). Responses are `no-store`.

| Route                                  | Body                                                                                                                                                                                    | Returns                                |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| `POST /financial/accounts`             | `{}`                                                                                                                                                                                    | The profile's accounts                 |
| `POST /financial/accounts/:id/preview` | `{actualAccountId, importStartDate, budgetCurrency}`, optionally `replaces` and `confirmDistinct`                                                                                       | What the mapping would plan; no change |
| `POST /financial/accounts/:id/map`     | `{actualAccountId, importStartDate}`, optionally `{previewRevision, budgetCurrency}`, `moveFrom` or `replaces` (with `adopt` and `adoptOpening`), `confirmDistinct` and `onlyUndecided` | The account after mapping              |
| `POST /financial/accounts/:id/unmap`   | `{}`                                                                                                                                                                                    | The account after unmapping            |

`importStartDate` is a calendar day (`YYYY-MM-DD`) or `null` for all history.
Mapping again to the same Actual account changes only the start date; a
different Actual account is refused with 409 `financial-account-already-mapped`.
Several financial accounts may map to the same Actual account in one budget
(since 2026-12-09; see [Several accounts in one Actual account](#several-accounts-in-one-actual-account)).
The account shape is
`FinancialAccountEntity` in loot-core, which the sync server reuses.
Accounts belong to the financial profile, so every budget of the profile lists
the same accounts, each with that budget's own mapping: `actualFileId` is the
request's budget when the account is mapped in it, otherwise `null`. One
account can be mapped in several budgets; each budget keeps its own Actual
account, start date and rows (since 2026-12-08). Another profile's account
answers 404, a budget of another profile 403 `budget-not-in-profile`, and a
malformed body 400.

**Preview** (since 2026-12-12, W2.3 slice 1). The preview shows what mapping
an account would plan before anything is saved, as `MappingPreview` in
loot-core:

- the rows and opening this account would add to the budget's plan;
- the removals still to apply to its rows (a removal recorded before an
  unmap still deletes on a mapping back);
- the transfers between its rows and another mapped account's;
- the wallet rows those transfers, or the target account, hold;
- a `revision`.

How it works:

- The server makes the mapping, reads the real projection and rolls it back
  in one transaction, so the preview cannot drift from the plan.
- A different Actual account is previewed as a move. The move itself is one
  call: `/map` with `moveFrom`, the Actual account it fills now, unmaps and
  maps in one transaction. It is refused with 409
  `financial-mapping-changed` when the mapping is no longer `moveFrom`. The
  app moves this way, so a refused move leaves the account importing where
  it was.
- The revision hashes all of these, without the Actual account's ID (so a
  preview for an account the app has not created yet matches the mapping
  that creates it) and without what only the budget's own syncing changes
  (acknowledged rows, link reports).
- The bank balance is not in the preview. The opening, which is hashed,
  already carries it.
- A mapping that sends `previewRevision` is refused with 409
  `financial-preview-changed`, and nothing is saved, when a source or a
  decision changed any of these since. `budgetCurrency` without a
  `previewRevision` is refused with 400.
- loot-core's `financial-account-preview` makes the call (`actualAccountId`
  null for a new account) and adds what only the budget can see
  (`financial-sync/history-preview.ts`), reading only:
  - a summary of the rows the sync would add (not those already in the
    budget): rows, pending rows, and in and out by month, and the opening.
    The opening is null when its row already sits in another account (a
    move), the user deleted it, or it is zero, which the sync does not
    write (since 2026-12-12, M4);
  - `already`: the planned rows already in the budget, by the account they
    sit in. On a move they stay there and are linked again, so they are not
    counted as added;
  - `alsoHere`: rows of the user's own in the target account whose bank
    transaction is already in the budget in another account. The sync
    leaves both;
  - `ownRowsOutside`: rows of the user's own (not written by the sync) in
    the target account that meet no planned row;
  - `balances`, posted rows only on every side, as the balance check
    compares them: the bank's balance (the opening plus the posted planned
    rows; null with no opening), the account's balance now, the posted rows
    the sync would add, how much the rows already linked in the account
    and its opening change when they follow the bank's amounts (`follows`;
    a reconciled row keeps its own), and the pending rows apart;
  - `openingWaits`: the sync holds the opening (`missing-row`) because
    another device wrote rows of this account, or the opening, that this
    one has not synced: a row the server was told about that is not here by
    its id, even when a copy holds its import ID, as the sync tests it. Only
    this mapping's plan is read; other bank accounts filling the same budget
    account are named on screen instead;
  - rows already linked here take the bank's status as well as its amount,
    so `follows` and `pending` move each to the side the sync leaves it on;
    a reconciled row, and a split whose amount changes, stay as they are,
    as the sync holds them (`locked`, `split`), and so does a row whose
    acknowledged row is missing while a copy holds its import ID
    (`mapping-conflict`). `amountsChanged` counts the linked rows whose
    amount changes, without status moves or the opening;
  - `openingHere`: the bank's opening is already a live row of this
    account. `openingHeld`: the bank changed it but the sync holds it where
    it is, reconciled (`locked`) or a split whose amount changes (`split`);
    the summary's opening is then the row's own amount, and the screen says
    it stays and shows the balances, since the account can end off the
    bank. A row the bank has not changed is never held, reconciled or
    not, as `decideBankChange` leaves it alone first. An opening whose
    acknowledged row is not on this device waits,
    whether a live copy holds its import ID (`duplicate-rows`) or only a
    deleted one does (`missing-row`);
  - whether the budget account is on Actual's own bank sync, which would go
    on adding copies;
  - the overlaps: each planned row the sync would add (not yet written
    anywhere, and with no row, live or deleted, holding its import ID) that
    meets live rows already in the account, of the same amount within
    Actual's ±7-day match window. The kinds are:
    - `merges`: Actual's import merges it into a row with no import ID;
    - `adopt`: exactly one row of another source fits, and it fits no
      other planned row;
    - `choose`: several rows fit, or a row fits several planned rows;
    - `held`, with `reasons`: the only rows that fit are reconciled or
      split, or one side of a transfer (`transfer`), or Actual would merge
      into a reconciled row, which its import skips. `reasons` lists every
      reason any of the rows has, the most restrictive first:
      `actual-bank-sync`, `reconciled`, `transfer`, `split`.
  - Each row says whether it is a split (`split`), so the screen can say
    "Will merge into your split" for a hand-entered one.
  - In an account on Actual's own bank sync, every overlap is `held` with
    `actual-bank-sync` first among its reasons. That sync re-reads about 90
    days on each run. It counts as on when the account has a linked bank
    account (`account_id`) or a sync source (`account_sync_source`).
    With strict ID checks an adopted row no longer matches it, so it adds a
    copy. Without them it fuzzy-matches the row and writes its own import ID
    back, and Big Money then adds a copy. The user turns Actual's bank sync
    off for the account first.
- **Adoption** (`financial-account-map` with `previewRevision` and `adopt`):
  - It holds the financial sync's lock from the map to the last write, so
    no sync on this device can add the bank's rows in between; a sync
    already running refuses it with `financial-sync-in-progress`, before
    anything is mapped. Another device of the same budget is not locked out:
    if it syncs in that moment, it can add the bank's rows the user chose
    to keep, and the adoption then finds their import IDs taken and undoes
    the map (`financial-adoption-changed`). The copies that device wrote
    stay, as any synced rows do.
  - It reads the current mapping first, and does not start when it cannot,
    since putting the mapping back needs it.
  - When the answer to the map is lost (`network-failure`), it reads the
    mapping again. If it holds the account and start date asked for, the
    map was made and the adoption goes on (or is undone) as if the answer
    had come; otherwise, the same account with its old start date
    included, the error is returned. If
    the mapping cannot be read either, the error is
    `financial-adoption-not-undone`, since the map may have been made.
    Requests have no timeout (`post`), so a server that never answers keeps
    the lock held, and the sync waits, until the connection fails.
  - The server maps first, and the app reads the new plan. Then, in one
    mutation, each chosen row gets the bank transaction's import ID, after
    a check that:
    - the ID is one of this account's planned rows, and no live row has it;
    - the row is live, in that account, with the planned amount and a date
      within the match window;
    - the row is not split, reconciled, a transfer, or Big Money's;
    - the account is not on Actual's own bank sync.
  - All or none: if any pair fails the check, nothing is written and the
    mapping is put back as it was (`financial-adoption-changed`). If the
    writes fail, the same (`financial-adoption-failed`). If putting the
    mapping back fails too, the error is `financial-adoption-not-undone`:
    the bank account stays mapped with nothing adopted.
  - A row imported from a file keeps no trace of its file ID once adopted,
    so importing the same file again adds a copy of it.
  - The next sync finds the row by import ID and changes only what the bank
    owns (D1): amount, date and status until the row is reconciled. Payee,
    category, notes and the cleared flag stay the user's.
- **The screen** (since 2026-12-12, M3): on Bank Sync, choosing a budget
  account or a new one for a bank account, or an earlier start date for a
  mapped one, opens the preview under the row. Nothing is saved until the
  person imports from it; a later start date only keeps rows out, so it
  saves at once. "Add to budget" on the connection's row skips the preview,
  as it only makes new accounts (L055).
  - It shows the rows it adds and the money in and out by month, pending
    rows, and where the rows already in the budget stay. It states the
    Starting Balance only when nothing of the user's own would stay after
    their choices: the sync writes no opening into an account with rows of
    its own (held `own-history`); a hand-entered row Actual's import merges
    is the bank's by then. When the opening waits for another device, it
    says that instead, and when other bank accounts already fill the target
    it names them, each with its bank, says the opening may wait for their
    transactions from another device, or that one may be added when their
    rows take the place of the user's, and leaves out the Difference, since
    the account holds their rows too. It says what rows already linked here
    change when they take the bank's amounts, with or without a Starting
    Balance. When the bank's opening is already here and rows of the user's
    stay, it says the sync keeps that opening at the bank's figure. Otherwise it shows the bank's balance,
    the account's balance after the import and the difference, and says
    the starting balance stays theirs. Both follow the person's ticks.
  - On a move it lists the user's rows whose bank copy sits in the old
    account, so they see why the totals differ.
  - Each overlap, oldest first: a unique pair ticked
    to keep, a choice between several (Import stays disabled until it is
    made, "None of these" included), "Will merge into your transaction" or
    "…into your split", and held rows with every reason and what the sync
    will do (added beside, or left out after a reconciled match).
  - An account on Actual's own bank sync gets a note to unlink it first.
  - The preview takes focus when it opens, and focus returns to the
    account's choice when it closes. The start date is locked while it is
    open, since the preview is for one date.
  - "Start after them" moves the start date to the day after the last
    overlap and previews again.
  - A stale preview (`financial-preview-changed`, or
    `financial-adoption-changed`) is replaced by a new one, with the reason
    shown. Every adoption error has its own message.

Each account lists `connections`, the `{provider, connectionId}` pairs it was
collected from (a Plaid Item's connection ID, say), so a client can show the
accounts under their bank connection. The provider's own account ID is never
returned (since 2026-12-09).

**Unmapping** (since 2026-12-09) removes, in one transaction, this budget's
link for the account and its transaction links in this budget. Other budgets
and other accounts sharing the Actual account keep theirs. Rows already in the
budget stay as ordinary rows that no longer follow the bank while the account
is unmapped: bank changes and removals do not reach them. The account is
recorded as left out of this budget, also when it was not mapped there ("Don't
import", since 2026-12-17); another profile's account answers 404.

**Adding an account by itself** (since 2026-12-17, L055). The app makes a budget
account for a bank account nobody decided about, 90 days back, without asking.

- **What is stored.** `financial_accounts_left_out` holds the accounts a person
  keeps out of a budget: unmapped there, or "Don't import" chosen. Mapping one
  removes its row. The account list sends it as `leftOut`.
- **`undecided`** in the same list is true when no budget of the profile that is
  not deleted maps the account or leaves it out, a live connection still
  reports it, and no such choice exists for a bank account it took over from
  or may be (`supersededBy`, `maybeSameAs`).
- **Two devices.** `/map` with `onlyUndecided` is refused with 409
  `financial-account-decided` once any choice exists, checked in the same
  transaction. So a second device, or one that is late, makes nothing.
- **The app** (`useAutomaticAdd`) syncs the budget first, and stops if that
  fails. It leaves to the button an account with `looksLike`, and one an open
  budget account without a bank may already be. For a card or a loan, which is
  money owed, a budget account holding money does not count as one.
- **Choices from before it was stored.** "Don't import" was never sent to the
  server, and it was also the default, so those accounts count as undecided
  and are added. An unmapped account is known by its rows: if any row in the
  budget, deleted or not, has one of its import IDs, it is recorded as left out
  instead. An account unmapped before it imported anything cannot be told
  apart, and is added.

**Mapping again** (to the same or another Actual account) does not duplicate
those rows. Rows from the new start date on are taken back under the bank
where they sit: the plan carries every live transaction from the start date
with the same import ID (`big-money:<canonicalId>`) and no linked row, and the
app's coordinator finds the row already in the budget by that import ID, in
whatever account it now sits, and links it instead of adding it (see
`decideSync`). From then on bank changes reach it again. Rows are not moved:
they stay in the old Actual account, and only transactions not already in the
budget are added to the new one.

A re-map never deletes rows the user kept (since 2026-12-09, coordinator
decision S1):

- A removal the source recorded while the account had no link in this budget
  (while it was unmapped, or before its first mapping) does not apply there.
  Mapping an account into a budget where it had no link sets
  `removal_excluded` on a new link for each removed transaction that has no
  link here; the plan lists no deletion for those, and the rows stay as the
  user left them. A transaction that comes back clears the flag, and in a
  budget where its account is unmapped its link goes altogether, so a removal
  recorded after that, still while unmapped, is excluded again at the next
  mapping. Unmapping drops excluded links too.
- A removal recorded while the account was still mapped, but not yet applied
  by the budget, still applies. Unmapping keeps the links of removed
  transactions whose removal is unacknowledged, so the removal deletes the
  row after a move to another Actual account or a restore of the old
  mapping. Changing only the start date of a mapping changes no links.
- A removal of a transaction dated before the start date that this mapping
  never linked is not listed, whenever it happens. The one exception is the
  pending removal above: the bank removed it while the account was mapped,
  so it applies after a re-map even when the row is dated before the new
  start date (coordinator decision D1, 2026-12-09).
- A removal recorded after the re-map, of a transaction inside the window,
  applies like any other: the source does not say when the bank removed it,
  only when it was observed.

Only rows the current mapping linked (imported, re-adopted, or kept pending a
removal) follow bank removals.

Known limit: a sync interrupted after writing a row but before its
acknowledgement leaves that row with no link. If the bank then removes it
while the account is mapped and the account is unmapped before the next
sync, the removal counts as recorded while unmapped and the row stays. A row the user deleted stays deleted (held `deleted-by-user`),
including rows deleted by closing the old Actual account, so its history does
not move to the new account. Rows in a closed old account are held
`account-unavailable`. `coordinator.test.ts` covers these cases.

loot-core calls these through the `financial-accounts-get`,
`financial-account-map`, `financial-account-unmap` and
`financial-account-map-new` handlers
(`packages/loot-core/src/server/financial/app.ts`). Mapping checks that the
Actual account exists and is open before calling the server, and refuses
an investment account into an on-budget account
(`investment-needs-off-budget`, W5.1 M2; the preview refuses it too). The
account's type comes from `/financial/accounts`; if that list cannot be
read, the mapping goes ahead as before and the sync holds the account's
rows `on-budget`.
`financial-account-map-new` maps the account to a new Actual account ID first
and creates the account under that ID only once the server agreed (off
budget for investment and loan accounts, on budget otherwise; the local
writes run in their own short mutation, not across the server call),
so a refused request leaves no empty account. If creating it fails, the
handler unmaps again (best effort). If the map's response is lost, it reads the
mapping back and goes on if the server made it; if that fails too, the screen
shows a mapping to a missing account until the person chooses again. The new account starts at 0,
and the next sync adds its Starting Balance row (since 2026-12-11; see
[Bank balances and opening rows](#bank-balances-and-opening-rows)). It is not undoable, since undo
would remove the account but not the server's mapping; unmapping is the way
back. The ledger plan and acknowledgement routes arrive with the ledger
coordinator that calls them.

## Scope and Storage

Construct `createFinancialStore(database, vault, profileId)` with the
server's SQLite database and a vault implementing authenticated `seal/open`.
The existing AES-256-GCM vault can be supplied by the caller. The module does not
read Plaid credentials or require Plaid to be enabled. Its migration adds separate
financial tables to Actual's server account database.

The caller must check the profile before constructing the handle: the person
is a member (`requireProfileMiddleware`), or a job or webhook took it from the
stored connection. Every query and encryption context is scoped to that profile
(since 2026-12-08; see [PROFILES.md](PROFILES.md)). Operations that touch one
budget (map, plan, acknowledge, and listing accounts with their mapping) also
take the budget's file ID; the module checks that it is an active budget of the
profile, and reads and writes only that budget's links
(`financial_account_links`, `financial_transaction_links`). The plan covers
every account of the profile, those not mapped in this budget held as
unmapped; an acknowledgement for a transaction whose account is not mapped in
this budget is refused with 404 `financial-transaction-not-in-budget`. Do not
expose the module through an endpoint accepting an unchecked profile or file
ID.

Financial payloads, names, descriptions, and original source documents are
encrypted with context binding. Source IDs, file/account/transaction IDs, versions,
content digests, ledger mappings, and when each transaction first arrived
(`first_seen_at`, below) are indexed metadata and remain plaintext.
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
  Each account may carry a `balance` (`{current, asOf}`): what the source says
  the account holds, signed like transactions (a debt is negative), as of when
  the source last updated it. `null` means the source reports none now (a
  balance kept from earlier is forgotten); leaving it out means the source does
  not report balances (a kept one stays).
- `transactions`: normalized transactions, without a canonical account ID or
  version.
- `coverage`: `{kind: "full"}` when the transactions plus the rejected
  transactions are everything the connection currently holds, so any other
  known transaction has been removed at the source; or
  `{kind: "partial", removed}` when only the listed transactions changed and
  removals are listed explicitly.
- `rejected`: records the adapter could not normalize, each with a reason.
  Kind `balance` reports a balance that could not be read; its account and
  transactions still import, and a balance kept from earlier stays.

`ingestBatch` registers the accounts, ingests each transaction at the batch
version, and then records removals, all in one transaction. A record the service
refuses (an account whose type changed, an empty name, an impossible date, an
investment account) is rolled back to its own savepoint and added to `rejected`;
the rest of the batch still commits. Transactions on an account that was
rejected or is missing from the batch are rejected too.

Rejected transactions are never treated as removed. A transaction that was
ingested earlier and fails normalization now (for example, its account dropped
out of a refresh) keeps its last good state. Adapters report a rejected
record under the source ID it was stored with, so a record whose payload can no
longer be read is still held. A batch with an invalid version or receipt time
fails whole before anything is written.

An observation that repeats what the source last said about that transaction,
apart from its version, receipt time, and raw document, is `unchanged` and
writes nothing; a raw payload difference alone is not a change. This holds for
`ingest()` as well as `ingestBatch`, so a later version with the same content
adds no observation to the history. Removals are
decided after ingestion, so a pending charge replaced by its posted version is
not mistaken for a deletion. A repeated or interrupted run is safe: the batch
either committed or did not. The summary counts created, updated, unchanged,
removed, and ignored (stale or superseded) transactions, and lists every
rejection.

The Plaid adapter is `createPlaidSource` in `packages/sync-server/src/plaid/source.ts`.
It makes no provider request: it reads one Item's stored account and transaction
records in one consistent read, uses the Item's revision as the batch version,
and reports full coverage. Full coverage means each run reads and decrypts the
Item's whole stored record set and every transaction already known for it; that
cost is accepted for retry safety and is the first thing to revisit if syncs
slow down. Currency precision comes from an explicit table that
holds only USD today; accounts in any other currency, and their transactions,
are rejected with a reason and not stored in the financial module.
The adapter reads `balances.current` as the account's balance (negated for
credit and loan accounts, where Plaid reports what is owed), dated by
`balances.last_updated_datetime` or, without one (most institutions), by when
the record was last stored. Every account refresh stores the record again, so
that date can be later than the balance, which Plaid caches for up to a day.
Investment and brokerage accounts send no balance: their value belongs to the
portfolio model. A balance with sub-cent precision is rejected as `balance`.
`createPlaidIngestion` composes the adapter with the store for an authorized
budget. The Plaid service runs it for the affected Item after every account
refresh, transaction sync, holdings snapshot, investment-activity read, and Link
completion.

The same batch carries the Item's investment data (see Portfolio):

- **Securities:** every stored security.
- **Holdings:** for each investment account a holdings read has ever
  covered, its full position set from the latest read. A position that fails
  normalization rejects that account's holdings, so they are never sent
  partial.
  - An account a later read leaves out, or every account once Plaid says the
    Item has no investment accounts, gets an empty snapshot. Plaid then
    reports no positions in it, and old positions must not read as current.
    The empty snapshot is the marker; there is no separate "no longer
    reported" state.
  - Holdings are only sent for accounts in the batch. An account Plaid stops
    listing altogether keeps its last snapshot, as its other data does.
- **Activity:** the window the activity reads covered (Plaid's
  `activity_window` record), with the stored investment transactions dated
  in it.
  - Within the window the stored rows are what Plaid last returned, except
    that Plaid's absence counts as removal only in the last 30 days, past a
    2-day margin inside the read's start (PLAID.md). Older history that
    ages out of an institution, or a record re-dated across the read's
    start, is never flagged.
  - Rows outside the window are not sent, nor are rows stored before a
    window was recorded. With no window recorded (an Item read before
    W1.2 PR 3) there is no activity part until the next refresh records one.

Plaid's numbers are read through `String()` into the exact parsers, and never
go through float arithmetic. Activity amounts change sign on the integer
string, since Plaid's positive amount means cash out.

Activity money (amounts, fees) keeps sub-cent digits rather than rounding,
within two limits that catch float noise:

- at most 4 digits past the currency's scale (6 for USD);
- at most 15 significant digits.

A double prints up to 17 significant digits, and its noise sits in the last
ones: `3 * 123456.1` prints as `370368.30000000005`. An activity amount or fee
past either limit is rounded to the currency's minor unit, half away from
zero, so a fraction of a cent never costs the record. One with more than 15
digits after rounding still rejects it (`financial-precision-loss`).

**What Plaid computed is rounded to the cent** (since 2026-12-22). A holding's
value (`institution_value`), its cost basis (`cost_basis`) and each tax lot's
cost basis are doubles Plaid works out, such as `4417.3245` or
`1234.5600000000002`. Each is rounded from the decimal Plaid printed (never by
float arithmetic) to the currency's minor unit, half away from zero, the same
rule as valuation and activity. Every reader (totals, gain, average cost,
derived cost) works in the minor unit, so a cost kept at a finer scale was
ignored as unknown, and one with float noise was dropped: both showed as an
unknown average and total cost. A value that cannot be read at all (17 digits
before the point) is still left out (null), and the position is kept.

A snapshot stored before the rule keeps its old figures; the next refresh's
digest differs, so it writes a new snapshot with the cost, with no migration.
Day-by-day cost before that refresh stays as it was read.

A security's close price that cannot be read exactly is null, so the security
and its holdings are kept.

What the position is built on still rejects the account's holdings: its
quantity and price, and its currency. Only USD is supported, so one holding in
another currency, or with no currency, rejects that account's snapshot until
the currency table grows. `GET /financial/accounts` gives each investment
account `holdings`: `tracked` once a snapshot is stored (even an empty one),
`missing` if none is, null for other accounts. Bank Sync says why a `missing`
account has none: its connection does not bring holdings, or Investments can
be added.

To add a source, write its adapter beside its connector and pass it to
`runSourceIngestion`. No change to `financial/` should be needed; if one is, the
interface is missing something and should be extended for every source.

## Portfolio

Investment data lives in `financial/portfolio/` (W1.2, the ingest half of
W5.1). It is a separate model, not ledger transactions: holdings and
investment activity never become budget rows. Cash transactions on an
`investment` account are still refused
(`financial-investment-requires-product-model`); activity is how those
accounts report what happened.

A `SourceBatch` may carry three optional parts. A batch with none of them
behaves as before, and its summary has no `portfolio`.

- `securities`: what the source says about each security the batch mentions:
  name, ticker, FIGI, type and subtype, cash equivalence, and close price with
  its date. CUSIP and ISIN are licensed and never stored. Each source alias
  maps to one canonical security. Securities of different sources are joined
  only when read (One security at several brokers). A later batch may refer to a security an earlier batch introduced.
- `holdings`: for each listed account, its **full** position set as read at
  the batch's `observedAt`.
  - A position is a security, a `side` (`long` or `short`), a quantity
    magnitude, a price with its date, a value, a cost basis, and tax lots.
    Unknown cost basis is `null`, never zero.
  - One position per security and side, so a long and a short position in one
    security stay apart.
  - An empty list means the account holds nothing. An account the batch does
    not list keeps its last snapshot.
  - If any position fails (an unknown security, a bad number, a duplicate
    security and side), the whole account's snapshot is rejected, so part of
    a position set is never stored as the whole. A batch that lists one
    account twice has every copy rejected (`financial-duplicate-holdings`).
  - Not modelled yet: option contract details (multiplier, strike, expiry,
    underlying), vested quantity and value, and the price's time of day. The
    Plaid adapter (W1.2 PR 2b) decides whether to add them as optional
    fields.
- `activity`: a **partial** read for one window (`from`..`to`, calendar
  dates, inclusive), with `readAt`, when the source was asked. A batch that
  sends stored records again keeps their read's time.
  - Each record has a type (`buy`, `sell`, `cancel`, `cash`, `fee`,
    `transfer`, `other`), a subtype, a signed quantity, a price, an amount
    (inflow positive, like transactions), fees, and an optional security.
  - A record dated outside its window is rejected. A malformed window fails
    the batch whole.
  - A `cancel` is stored as its own record; applying it is valuation's job
    (W5.1).
  - A later version may move a record to another account of the same
    connection; it moves.
  - A record missing from a re-read window is never deleted: it is flagged
    `missing: {version, observedAt}`, from the first read that left it out,
    and kept for review. All of these must hold:
    - the record is dated within the window;
    - it is from the same connection;
    - this read did not name it (one the read rejected is still at the
      source);
    - an earlier version read it. Flagging raises its version, so an older
      read arriving late is stale for it.
  - Only a later read that has the record again clears the flag. The summary
    counts newly flagged records as `activity.missing`. Showing them in a
    review queue is W5.1's.

Holdings and activity are accepted only for accounts of type `investment` that
the same batch registered. Rejections use the kinds `security`, `holding`
(under the source account ID) and `activity`.

**Exact numbers.** Quantities are `{units, scale}` and prices are
`{code, units, scale}`, both signed integer strings with scale 0–18. The W5
plan said 9 and 10; the coordinator raised both to 18 on 2026-12-11, because
some crypto assets carry up to 18 decimals and one finer position would
otherwise drop its account's whole snapshot (L013). `decimalToQuantity` and
`decimalToPrice` (`portfolio/numbers.ts`) parse a provider's decimal exactly at
its smallest scale, exponent notation included (`String(9.5e-7)` is
`"9.5e-7"`). They refuse digits past 18 decimals that are not zeros, rather
than round. A double's shortest printed form has at most 17 significant
digits, so it always fits; the parser keeps exactly what was printed.
Quantities and prices are stored at their smallest scale, so `1.0` and `1`
are the same content and never write a new snapshot.

**Malformed input** is a rejection, never a server error. A record that is
not even an object (a `null` in `securities`, `holdings`, `positions`,
`taxLots` or `activity.records`) is reported under `(malformed)`, or under its
account when it sits inside a position set. An `activity` without a window or
records fails the batch whole (`invalid-financial-batch`).

**Versions.** Every record and snapshot compares the batch version with the
latest version the store has seen for it:

- Identical content is `unchanged` at any version, and writes nothing beyond
  noting that version. A batch older than one that repeated the latest state
  is still stale.
- Different content at a lower version is `stale` and ignored.
- Different content at the same version is rejected
  (`financial-source-version-conflict`).
- Different content at a higher version updates the record. For holdings it
  adds a snapshot, so each account keeps a dated series per source, and a
  price change writes exactly one new snapshot.
- A snapshot keeps the batch that first read it (`version`, `observedAt`) and
  the latest batch that read it again (`confirmedVersion`, `confirmedAt`), so
  a reader can tell how fresh it is. Within one source, snapshots are ordered
  by version, not by receipt time. Version counters of different sources do
  not compare: when several connections feed one account (a relink, say),
  `latestHoldings` returns the latest snapshot of the source read most
  recently (`confirmedAt`). An activity record's `version` is the latest batch that read
  it.
- The order of positions, and of a position's tax lots, carries no meaning.
- The summary counts securities, snapshots and activity as created or
  written, updated, unchanged, and stale.

**Storage.** The `portfolio_*` tables (migration
`1797148800000-financial-portfolio`) belong to the profile.

- Every row is deleted with the profile, directly or through its account.
- Payloads are sealed with the profile's financial context. IDs, versions,
  receipt times and activity dates are plaintext.
- The financial service exposes reads only:
  - `portfolio.securities()`;
  - `portfolio.closePrices()`, by security and day;
  - `portfolio.latestHoldings(accountId)`;
  - `portfolio.holdingHistory(accountId)`, each source's series together,
    oldest first;
  - `portfolio.activity(accountId)`, by date.
- Another profile's account reads as not found.
- The Plaid adapter (`plaid/source.ts`) sends these parts; see Source
  Adapters.

### Daily closing prices

Since 2026-12-15 (W5.1), ingestion also keeps each security's closing price
for each day one was dated, in `portfolio_close_prices`, from migration
`1797900000000-portfolio-close-prices`. A security keeps only its latest close,
and an earlier one cannot be read from Plaid's holdings later.

- One row per profile, security and day. The day is the price's own date
  (`closePriceAsOf`), never the day it was read. The price is sealed and bound
  to its security and day; IDs, day and version are plain.
- A later read of the same date replaces that day's price and no other. An
  older read never does, but it records a date no other read has. A retry
  writes the same price again.
- A close without a date is not recorded: it belongs to no day. Nor is a
  missing price. Neither changes what is already kept.
- This is the source's closing price, not the broker's price on a position
  (`price`, `priceAsOf`), which can be from the middle of a day. Those stay in
  the holding snapshots.
- It starts empty; the next refresh records the first close. Earlier days, and
  days with no close, have no row. They are unknown: a reader must not invent
  a price, and weekends and market holidays normally have none.
- Rows are deleted with their security, so with the profile, and are in server
  backups like the rest of the account database. Disconnecting keeps them.
- A connection linked again brings new security IDs, so its closes start a new
  series. A holding's day change reads its own security's closes only, so it
  is unknown again for the first day.
- Plaid sends only the latest close, so a server first reads a security with
  nothing to compare it with: the day change is known from the next trading
  day it reads. The connection refresh runs every six hours
  (`REFRESH_EVERY_MS`), so at least one read falls between a close and the
  next open; no extra job is needed.
- A holding's page lists its closes, the newest first, at most 400 (more
  than a year), one per trading day (`PortfolioHoldingDetail.closes`,
  `portfolio/holding.ts`), and draws them as a line above the table. Each
  change in the table is from the row below; when a weekday lies between the
  two, it says from which day.

### Day change

`portfolio/day-change.ts`. A position at its price, less the same shares at the
latest kept close from a trading day before (`PortfolioDayChange`: both days,
how many trading days apart they are as `sessions`, the amount, and the
earlier value for a percentage). Both values are rounded to cents
first, so it is the difference between two figures a person could check.

- A position is valued at the newest price known for it
  (`atNewestPrice`). A broker can send an old price again under a new date
  while the source's close for that day has moved on, so a kept close from
  the trading day of the position's price, or later, stands in for it, with
  its own date: price, value, gain, day change and `pricedOn` all use it. The
  broker's own price still checks the broker's figures (a holding's value
  break, the account's total against the broker's). Crypto, an undated price
  whose day is not known, and a price in another currency keep theirs. The
  value history keeps the prices of each read. Until 2026-12-24 the broker's
  price was used, dated as the broker said.
- The later day is the price's own date. A price the broker sends without one
  takes the date of the latest close when the two prices are equal. A US
  dollar price that differs from that close is newer than it: when the read
  that first saw it was made before a second trading day after the close had
  opened (9:30 in New York, `sessionOpenedBy`), it can only be from the next
  trading day, and takes that date. Otherwise its day is unknown.
- A price dated on a weekend or a market holiday is the last close dated again,
  so it counts as that trading day's: Saturday still shows Friday's change.
  Each holding has that day as `pricedOn`, whether or not its change is known.
- The earlier price is a kept close, never a broker's midday price: the latest
  one from a trading day before the price's (for crypto, a calendar day
  before). Normally that is the trading day before, and `sessions` is 1. When
  the server read no close for it (it was off, or the source skipped a day),
  the change is from the older close and `sessions` counts the trading days it
  covers (`tradingDaysBetween`). The Portfolio's day change leaves such a
  change out, so two periods are never added up; the holding's row and page
  show it as the change since that day. Until 2026-12-18 an older close was
  never used and the change was unknown.
- `portfolio/trading-days.ts` works out the New York Stock Exchange's holidays
  from its standing rules. Only prices in US dollars use them; in another
  currency every weekday is a trading day, so the day after that country's
  holiday is unknown. So is the day after a one-off closing.
- `null` is unknown, never zero: no close kept from before the price's day (a
  security new to the server), or a split, spin-off or merger dated on or after
  the day of the earlier close, at any broker that holds the security.
- **Why it is unknown** is on each holding as `dayChangeGap`
  (`PortfolioDayChangeGap`), so the screens can say so rather than a bare
  "unknown": `first-close` (new; with the first close's day), `no-price`,
  `no-price-date`, `split`, `activity` (activity not read for the period) or
  `shares` (a share count the records do not explain). Null when the change is
  known, and for cash. A split is named before activity and shares.
- It is also unknown until the connection's activity answers for the whole
  period: read from the earlier close's day to the price's, with no record of
  those days refused, and asked for after this price was first read. A split nobody has
  reported yet would otherwise read as a crash. A refresh reads
  Plaid's activity in the same job when the holdings changed, so a new close
  normally has its change when the job ends. If that read fails, the change
  waits for the next refresh.
- And when the account's share count changed since the read before the earlier
  close's, the whole account must add up between the two reads (see Money added);
  otherwise the change can be a split the broker has shown but not posted. The
  same count needs no record. A difference under a hundred-thousandth of the
  position is rounding.
- **A price that moved by the size of a split** (`portfolio/split-size.ts`)
  leaves the change unknown: 3:2, 2:1, 3:1, 4:1, 5:1, 10:1, 20:1 or the reverse,
  each within 10% for the market's own move. A broker can show the new price
  before the new share count and the record, and 10 shares going from $100 to
  $50 would read as $500 lost. The cost: a real move of that size, such as a
  fall of 50%, is unknown that day too, and options make such moves more often.
  The next day's change is known again. Crypto does not split and is left out.
  `isSplitSuspected` on the holding says so, unless a broker has reported the
  split, and the screens mark the portfolio's value as uncertain that day.
- Shares bought that day count as if held since the close before.
- Cash has none.

### Money added

`portfolio/flows.ts`, `checkpoints.ts` and `history.ts`. The net money put into
an account between two checkpoints of its value history, so the rest of the
change is the market's (prices, dividends, interest, fees and taxes).

- **In or out:** deposits, withdrawals, contributions, distributions, and
  transfers of cash or shares. A contribution that buys shares directly, as in
  a 401(k), counts; so does a distribution that sells them. Shares moved are
  worth quantity × price, signed by the quantity.
- **Neither:** trades, reinvestments, dividends, interest, fees, taxes, splits,
  mergers, exercises.
- **A checkpoint** is a day whose holdings add up with an earlier checkpoint's:
  every record dated after the first day and up to the second, each used once,
  gives exactly the change in every holding's shares and in the cash. Cash must
  agree to the cent, or to the cent with the fees the records report beside
  their amounts. `added` counts from the date in `addedSince`. The days passed
  over have no `added`: something is not posted or not settled, and they are
  part of the combined period.
- **When none agrees within seven days** a record is taken as lost. The count
  starts again at the next day with no record dated in the four days up to it,
  so no settlement is pending. The first day must be like that too.
- **An account that never lists cash** adds up only when its records spent all
  that came in, as in a 401(k). A deposit left in cash nobody shows would read
  as a loss.
- **Unknown (`null`, never zero)** between two days also when: the
  activity of those days was not read, or was asked for before the later
  holdings were read, the connection's latest read refused a record of those days
  (or one with no readable date), the
  holdings without a value are not the same ones in the same number, a record does not say which it was (no subtype, "pending
  credit", "adjustment", another type) or what it was worth, or the account
  went from no positions to some or back, which is also what a source dropping
  an account looks like.
- **Every account together:** `added` counts from the latest day that every
  account has a checkpoint with, so one unsettled account makes a longer period.
- **A split shown in two parts:** a day with a split's price and no record of
  it, or the record without the price, is no checkpoint, since its value is
  wrong by the split. The next day counts from the checkpoint before. A real
  move of that size is then in the next day's period. A broker that takes longer
  than one day to show the other part still gives a wrong figure.
- **What no read can tell apart:** a record that never comes and another of
  exactly the same size, still waiting, in one period. `random-histories.test.ts`
  plays invented accounts with late, lost and unsettled records, and requires
  every other figure to be right or unknown.
- Only the connection the later point came from counts: after a relink, both
  report the same days. A record its source no longer reports is left out.
- `portfolio_activity_coverage` (migration
  `1798000000000-portfolio-activity-coverage`) keeps the dates each
  connection's reads cover, when the source was last asked (`read_at`, never
  when a batch sent the stored records again), and the date of each record that
  read refused (`refused_on`, null when unknown). It
  starts empty; the next refresh fills it. Rows are deleted with the profile.
- `started`, on a point of every account together, is the first value of the
  accounts first read that day, or `null` when one of them is unknown.

### One security at several brokers

`portfolio/matching.ts`. Each position has a `holdingId`, the same for one
security everywhere it is held, so a screen can show one row for it. Nothing is
merged in storage: accounts, closes and activity stay under their own security.

- The same FIGI is the same security.
- So is the same ticker, type and price currency at different connections, for
  equities, ETFs, mutual funds and crypto only: every bond and option of an
  issuer can carry its ticker.
- A ticker joins nothing when the securities that share it carry two different
  FIGIs, or when joining them would put two securities of one connection
  together, since a source that lists two means two.
- The currency is the latest close's, or the last kept close's when a read
  leaves it out. One that never had a close is joined by FIGI only.
- The ID is that of the security stored first. It is worked out on each read
  and **can change** when a source reports a FIGI, ticker or type differently,
  or another broker is linked. Nothing may store it; a link made from one must
  still find the holding through any of its securities' IDs.

### Valuation and reconciliation

Since 2026-12-12 (W5.1 M1, `plans/w5-1-overview.md`). Pure functions in
`portfolio/valuation.ts`, `portfolio/reconciliation.ts` and
`portfolio/overview.ts` turn the stored snapshots into the read models of
`loot-core/src/types/models/portfolio.ts`. They read no clock and no SQL;
the financial service gathers the rows and passes the time.

**Rounding order.** It is fixed, and a test fails if it changes:

1. Per holding, quantity × price is computed exactly, as an integer at the
   sum of the two scales (a 1-decimal quantity times a 3-decimal price is
   exact at 4 decimals). Nothing is rounded on the way.
2. That product is rounded **once** to the account currency's minor unit
   (cents), half away from zero. A short position's value is the negative.
3. Account totals, cash and unrealized gain are **sums of those rounded
   values**, so a total always equals the rows on screen.

The fixture (`portfolio/testing.ts`) holds 2.5 × 10.002 = 25.005 and
0.5 × 40.01 = 20.005. Rounded one by one they give 25.01 + 20.01; rounding
the account's exact total (3,275.755) once would give 3,275.76 instead of
the broker's 3,275.77.

**Holding value.** Quantity × the broker's price, in the account currency.
A price is never negative: a stored one is refused (`invalid-financial-price`,
rejecting that account's snapshot), and the Plaid adapter leaves a negative
price out so the broker's value counts instead.
With no price, or a price in another currency, the broker's own value for
the position is used (`valueFrom: 'broker'`). With neither, the value is
`null`: the account total leaves it out and counts it in `unknownValues`, so
the screen marks the total partial. When no holding of an account has a
value, its `total` and `cash` are `null` (unknown), and so is its value
history point; a currency's totals leave such an account out, counting its
`unknownValues`, and are `null` only when no account's value is known.
Unknown is never zero.

**Cash.** A holding whose security has type `cash` or is a cash equivalent
(settled cash, a money market or sweep fund) counts in the account's `cash`
line as well as in its total, once.

**Unrealized gain** is value − cost basis for a long position whose basis is
known: the broker's, or one worked out from the trades (Cost from trades). A `null` basis gives a `null` gain, counted in `unknownBasis`; a short
position's gain is unknown until lots (W5.3). Cash has no gain and is not
counted as unknown. An account's or a currency total's `unrealizedGain` is
the sum of the known gains, counted in `knownBasis`: `null` when
`knownBasis` is 0 (unknown, never $0), and partial when both `knownBasis`
and `unknownBasis` are above 0. **Weight** is the value over the account total, in
percent to 2 decimals, rounded half away from zero from exact integers.

**The value check** (`reconcileValue`), against the broker's account total
(Plaid's `balances.current`). Only a total read in the same batch as the
holdings is checked: the snapshot's own connection's entry in
`financial_account_balances`, whose batch version is between the batches
that first and last read the snapshot. Its `asOf` is the institution's own
time (a Friday close read on Monday is still Friday's), so it is shown as
`brokerAsOf`, not compared. Any other total (a later read that left the
holdings out, or another connection's) gives `not-checked`
(`broker-total-stale`, with `brokerAsOf`) rather than a false break.

- `reconciled`: the account total is within one minor unit (a cent) per
  holding of the broker's total, **and** no holding's computed value is more
  than one minor unit off the broker's own value for it.
- `unreconciled`: otherwise, with `difference` (total − broker),
  `tolerance` and the number of `holdingBreaks`. Each holding carries its
  own `valueBreak`.
- `not-checked`, with a reason: no broker total (`no-broker-total`), a total
  in another currency (`currency-mismatch`), an unknown value
  (`values-unknown`, since a missing value would read as a break), or no
  holdings yet (`no-holdings`).

The quantity, cash and basis roll-forward checks of the W5 plan need
activity and lots, and come with W5.2 and W5.3.

**Stale.** An account's figures are stale when the connection that sent its
latest snapshot left the account out of its last refresh
(`not-in-last-refresh`), or when its oldest price is dated before the
previous trading day (`price-old`; the date is the UTC day of the request,
and holidays are those of Day change). Each carries `lastSeenAt`, when that connection last
returned the account.

**Which snapshot is current** (`portfolio/selection.ts`), one rule for the
overview and the history, at any moment: each connection's current
snapshot is the last it had read by then; across connections (a relink, or
two feeding one account), the one with the latest known read by then. Reads
are discrete: a snapshot is known to have been read at its `observedAt` and
its `confirmedAt` (the last re-read), and not in between, so before its
`confirmedAt` its latest known read is its `observedAt`. Equal reads go to
the snapshot first read later, then to the greater snapshot ID. The history
on any day is the snapshot this rule gives at the end of that day, and its
last point is what the overview shows.

**Value history.** One point per day the current snapshot changed, at each
moment a snapshot was first or last read; the value holds until the next
point. **Days are New York dates** (`marketDate` in `trading-days.ts`), the
US market's day, so a read on a Friday evening in America is Friday, not a UTC
Saturday; the screens label times in local time. Several changes in one day keep the last with every
holding valued, else the last (see Tracking accounts, Unknown values); so
the last point is the overview's snapshot unless that read is incomplete
and an earlier one that day was not. An identical
re-read writes no snapshot: it adds no point while its snapshot is already
current, and adds one only when it makes its connection's snapshot current
again over another connection's (a relink read again).

**Routes** (POST, with the usual session, profile and budget checks):

- `/financial/portfolio/overview`: every investment account of the profile
  (`PortfolioOverview`), each with this budget's mapping, and totals per
  currency. An investment account no source has sent holdings for is listed
  as `no-holdings`. `dailyValues` has each mapped account's value on the days
  every holding had one: what its monthly rows are worked out from.
- `/financial/portfolio/holdings`: the overview, every position of every
  account with its day change and `holdingId`, and the accounts' value
  histories added up per currency (`PortfolioHoldings`). In that history an
  account's first value is `started`: neither added that day nor the market's.
- `/financial/portfolio/accounts/:id`: one account's summary, holdings
  (largest value first, unknown last), value history with the money added, and
  its activity, the newest first, with the last day that was read for
  (`PortfolioAccountDetail`). Activity its source no longer reports is left out. Another profile's account answers 404
  `financial-account-not-found`; an account that is not an investment
  account answers 404 `financial-portfolio-account-not-investment`.
- `/financial/portfolio/holdings/:id`: one security at every investment
  account that holds it, or did (`PortfolioHoldingDetail`); `:id` is the
  `holdingId` of `/financial/portfolio/holdings`, or the ID of any security in
  it, so a link still works after that ID changes. It has the positions, the tax
  lots (the oldest first in each account), what the shares held were worth and
  cost by day, and its activity. A position whose broker sends no lots is one
  lot with `isReported` false and no date. A lot's value is its part, by
  shares, of the position's value (from its price, or the broker's value with no
  price), rounded so that lots for every share add up to it. A day with any part unknown has a
  null value or cost. Another profile's holding answers 404
  `financial-portfolio-holding-not-found`.

The app reads them through the loot-core handlers `portfolio-overview-get`,
`portfolio-holdings-get`, `portfolio-account-get` and `portfolio-holding-get` (`server/financial/portfolio.ts`).

- `/financial/dev/portfolio-fixture`, on a dev or e2e server only
  (`NODE_ENV` `development` or `test`, `allowsFixtureData`; a deployment has
  no such route and answers 404): loads an invented investor
  (`portfolio/demo.ts`: three brokers, nine months of reads, ending on a fixed
  day) into the request's profile; a second load changes nothing. Its one caller is `portfolio-fixture-load`, from `/dev/demo?portfolio=1`
  in a dev or e2e build. The e2e portfolio tests run it on a server of their
  own (`packages/desktop-client/README.md`).

The Portfolio page (`/portfolio`, `components/portfolio/` in the app) reads
`/financial/portfolio/holdings` and adds up on the client what it filters
(`holdingRows.ts`), in exact minor units:

- Positions with one `holdingId` and side are one row. A row's average cost is
  unknown when any part's cost is; its sums leave the part out and say so.
- The day change is for the latest day any holding other than crypto has a price
  for, from the trading day before (`sessions` 1). A holding priced before that
  day says "no price since" its day, and is left out. So is one whose change
  is from an older close: its row shows that change "since" its day. A holding
  with no change says why (`dayChangeText.ts`): "new today", "no price date",
  and so on, and its page says it in a sentence.
- The holdings can be sorted by the biggest move of the day, up or down
  ("Biggest moves first" on a computer, the sort list on a phone). Changes
  over several days and unknown ones come last.
- The split of the change (`valueSplit.ts`) is the last value less the first,
  less `added` and `started`: the rest is the market's. It ends on the last day
  `added` is known for, and is unknown when a day before that is not.

### Cost from trades

Since 2026-12-20 (W5.3, first slice; `portfolio/derived-basis.ts`). A broker
often sends no cost for a position (Plaid's `cost_basis` is null for many
Fidelity holdings). Big Money then works it out from the account's activity,
when it can show it is right, and never otherwise.

- **The broker wins.** A position's own cost, or its tax lots' when they
  cover every share, is used as sent (`basis.source` `broker`). Nothing below
  runs for it.
- **Replay.** The records of the position's account and holding
  (`holdingId`), from the connection that sent the snapshot and not flagged
  missing, dated up to the snapshot's day, oldest first (within one day,
  what adds shares first). Each buy is a lot: its shares at its price, to the
  cent, plus its fees; with no price, the cash it took. A reinvested dividend
  is a buy. A sale, or shares moved out, takes the oldest lots first, and its
  part of a lot's cost leaves with it, rounded half away from zero; the lot
  keeps the rest exactly. A split or a stock distribution spreads its shares
  over the lots, so each keeps its date and the total cost is unchanged. Cash
  dividends and fee records change no cost. Shares, compared at 18 decimals,
  are exact: no tolerance.
- **What the records do not explain** were held before the first day read
  (`coverage.from`). They are the oldest lot, so sales take them first, and
  they have no cost.
- **Result** (`PortfolioHolding.basis`):
  - `derived`, with `since`, the day of the oldest share held, when every
    share held has a cost. It is the position's `costBasis`, and its gain is
    known. The holding page lists its lots (`isDerived`).
  - `partial`, with the cost and number of the shares that have one, and
    `gap`, why the rest do not. `costBasis` and the gain stay null; a total
    with one is partial.
  - `unknown`, with `gap`:
    - `before-history`: no share held was bought within the trades read;
    - `no-history`: the connection's activity was never read;
    - `activity`: activity was not read up to the snapshot, or after it was
      read, or a record was refused (`coversPeriod`);
    - `shares`: the records explain more shares than are held, or sell
      shares not held;
    - `transfer-in` and `unpriced` (as `gap` of a partial or alone): shares
      moved in without a cost, or bought without a price or amount;
    - `corporate-action`: a spin-off, merger, exercise, assignment or expiry,
      or a cancel or unknown record that moved shares;
    - `short` and `option`: not worked out.
- **Counts.** An account and a currency total count `derivedBasis` (within
  `knownBasis`) and `partialBasis` (within `unknownBasis`).
- **History.** The holding page's cost by day works each day's snapshot out
  the same way, from the records up to that day.

**Limits.** Plaid serves at most 24 months of investment activity, and
**Load history** (`plaid.activity-backfill`) already reads back to that
limit (today − 730 days); the daily refresh reads only the last month until
it is loaded. A position bought before the window, or moved in from another
broker, keeps those shares unknown, so its gain stays unknown; only a sale of
all of them makes the rest whole. Fractional shares a broker rounds
differently from its own records (a quantity of 3 decimals against records of 6) do not add up exactly and read `shares`. A trade the holdings show before
the activity does reads `activity` until the next read. Realized gains, terms,
wash sales, and a cost entered by hand are later W5.3 slices.

### Tracking accounts

W5.1 M2. A mapped investment account is a tracking account: its budget
account holds its market value, written as rows, off budget, so a market
move is neither income nor spending. `projection.ts` builds them from the
value history (`portfolio/tracking.ts`, pure):

- **Starting Balance:** the opening (`tracking: true`) is the first value
  with every holding valued, dated on its day. The import start date does
  not apply: holdings have no history before the first read.
- **Monthly rows** (`valuations`): one for every calendar month, from the
  opening's, that has a point in the history: the month's closing value
  (its last point with every holding valued) less the previous close (for
  the first month, less the opening), dated on that point's day. Import ID
  `big-money:valuation:<financial account>:<YYYY-MM>`, payee "Market value
  change", notes saying that until W5.2 imports activity, money added or
  taken out is in the change too. A month with no change is planned at 0:
  never added, but a row written for it earlier is set back to 0 (a later
  read that returns to the previous close). A month the server holds a row
  for that is no longer in the history (a restated history) is planned at
  0 too, dated on its first day.
- **Months are New York months.** A point's day is its New York date (as in
  the value history), so a read at 7 p.m. on 31 December in New York (00:00
  UTC on 1 January) closes December. Until 2026-12-20 days were UTC dates; a
  month row that the change moved out of the history is planned at 0 as a
  restated history. The server does not know the budget's time zone; this
  matches the history the screens show. Wealth still counts a Starting Balance
  or market value row dated the day after its today as today's
  (`shared/wealth/readLedger.ts`), for a budget west of New York and for rows
  written before the change; a row a person dates tomorrow still waits.
- **Unknown values** (a holding with no price, or one in another currency):
  such a read is not a market value. A day's point is its last read with
  every holding valued, if any, else its last read (marked by
  `unknownValues`), so a later incomplete read never replaces a complete
  one that day. A month's close is its last complete point. A past month
  with no complete point is planned at 0, never held: its change is in the
  next complete month's. Only the latest month, while it has no complete
  point, is planned `incomplete` and held `value-incomplete` (listed in
  Review) until a complete read arrives. Each change is from the previous
  close by this rule, so the rows always add up to the latest complete
  close (`tracking.test.ts` checks this after every read of random
  sequences). While the latest point has unknown values the balance is
  unavailable (`value-incomplete`); with no complete point at all there are
  no rows.
- **Balance:** the latest complete total, as of the snapshot's
  `confirmedAt` (its last read), so the opening plus the rows always add up
  to it. Also unavailable as `balance-unknown` before any snapshot,
  `currency-mismatch` in another currency, `amount-not-representable` past
  hundredths.

An identical re-read writes no snapshot and adds no point, so the plan does
not change. The server keeps which budget row holds each month
(`portfolio_valuation_rows`: file, profile, account, month, Actual
transaction; acknowledged in `valuations` on `/ledger/acknowledge`, cleared
on unmap). One row cannot hold two months, a month and an opening, or a
month and a transaction (`financial-transaction-already-mapped`), and a
month must be `YYYY-MM` on a mapped investment account.

The app (`financial-sync/valuations.ts`) follows each month as an opening
follows the bank, with the same held reasons: found by its acknowledged row
or import ID; followed until the user reconciles it (`locked`); a split
one (`split`) and a deleted one (`deleted-by-user`) are left alone; another
device's row that has not arrived (`missing-row`) or two copies
(`duplicate-rows`) make the balance check wait, with no adjustment offered,
until the row is here once. A month never waits for the account's own
history. Written straight to the budget, cleared, no category, no rules.

**Wealth tells the rows apart by day** (2026-12-23, `shared/wealth/spreadValuations.ts`):
it puts each month's row on the days of `dailyValues`, in memory only, when they
add up to it exactly. A row that does not follow them, such as a reconciled
month, stays whole, and the change over a day or a week inside it is unknown.

**The rows are not listed as transactions** (2026-12-23). They stay in the
budget, so balances and net worth count them, but account pages, search and
Wealth's lists of changes leave them out (`shared/valuations.ts`). The account
page shows them as months in a strip, whose "See each month" lists the rows.
One the user split is listed. Export, queries and reports still include them.

**Reconciling locks a month for good.** Reconciling the account mid-month
reconciles that month's row too, and bank sync never changes it again, so
later reads in the month stay out of it. The balance check says how far the
reconciled months are from the market value ("Your reconciled months differ
from the market value by …"); unreconcile the row to let it follow again.

**Transfers into a tracking account** are counted twice: the market value
already includes money moved in. The balance check counts the rows in a
tracking account that bank sync did not write (`trackingTransfers`) and
says so, offering no adjustment: categorize the outflow in checking as a
transfer to an off-budget account without a matching row here, or delete
the row. Until W5.2 imports investment activity, nothing pairs them.

Only off budget. Mapping refuses an investment account in an on-budget
account (`investment-needs-off-budget`), in the app and again on the server:
the app says whether the budget account is off budget (`offBudget` on
`/accounts/:id/map`; the server cannot see the budget) and the server
refuses an investment account without `offBudget: true`. A mapping made
before this check, or an account moved on budget later, is held at sync:
the opening is held `on-budget`, once per account, no month is written or
decided, and the account's balance is unavailable (`on-budget`), so no
adjustment adds the value as income. Bank sync warns once per such account,
saying to map it off budget in Bank Sync; Review does not list it (the fix
is the mapping, not a row), so the held count, which is Review's, leaves it
out too. Months held for other reasons are listed as kind `valuation`, key
`valuation:<account>:<YYYY-MM>`.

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
verification, optional pending predecessor, optional transfer hint, optional
counterparty, optional refund hint, and original JSON source data.

The **refund hint** (`refundHint: true`) says the source calls the row a
refund: Plaid when its name has the word "refund" or "return" (not
"credit", which interest and cashback credits use too), Venmo for a refund. It is one of the signals refund matching needs before
linking without asking (see [Refunds and repayments](#refunds-and-repayments)),
and never reaches budget rows.

The **counterparty** (`{ name, kind, entityId? }`) is who the money went to or
came from, as the source names them. `kind` is `merchant` or `person`.
`entityId` is the source's stable ID for them, when it has one. It is left
out when the source names nobody, and for money moving between the user's
own accounts. W2.2 uses it to match a refund or repayment to the purchase it
pays back (`plans/w2-2-refunds.md`). It never reaches budget rows.

Every adapter names a counterparty the same way (`financial/counterparty.ts`):
the name is trimmed with its runs of spaces collapsed, and a blank name
means no counterparty, not a rejected row. Matching compares the entity ID
when both rows have one, else the name ignoring case and runs of
spaces. It never compares `kind`, which says only what the source
knows.

- **Plaid:** the recognized merchant (`merchant_name`, with
  `merchant_entity_id` as `entityId`). Plaid names people only in free
  text, so a row without a merchant has none, and a transfer or card
  payment (`transferHint: true`) has none either.
- **Venmo:** the other party of a payment or a refund, always a `person`:
  the mail does not tell a business profile from a person, so a refund has
  the same kind as the payment it pays back.

Rows stored before counterparties get theirs from the stored Plaid record at
the next ingestion after a refresh, as an ordinary update. A refresh raises
the Item's revision, which is the batch version. An ingestion run without a
refresh reads the same version with new content, so it reports those rows
as `financial-source-version-conflict` rejections. They are held, not
removed, until the next refresh.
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

### Replacing a source (W2.3 slice 4)

Since 2026-12-12 (M1 of [plans/w2-3-replace.md](../../plans/w2-3-replace.md)).
A bank account linked again (a new Plaid Item for the same bank account) gets
new provider IDs, so it is a new financial account with new canonical
transactions. Mapped beside its old link it would add every row a second time,
with a second Starting Balance.

- **Fingerprint.** An adapter may give an account definition a `fingerprint`:
  what names the bank account across connections. Plaid's is the Item's
  institution, the account's type, subtype and mask; none without an
  institution or a mask. It is sealed with the account's payload, recorded on
  the next refresh for an account stored before it existed, and never sent to
  the app.
- **`looksLike`.** In a budget's account list, an account not mapped there
  whose fingerprint matches an account mapped there through another
  connection names that account. Two accounts one connection still reports
  (cards of one login with the same mask) never count as one. An account the
  connection's latest batch left out does count: Plaid can give a bank account
  a new `account_id` inside the same Item, and the old one then drops out of
  the Item's accounts. Null otherwise; an older server omits it.
- **`supersededBy` and `maybeSameAs`.** In the same list, for a reader that
  adds accounts up, such as Wealth. The server does the matching
  (`financial/relinked.ts`) and sends only account IDs of the signed-in
  profile, never the fingerprint or a hash of it. `supersededBy` names the
  account that took over, mapped or not, and only when that is certain: the
  same fingerprint, name and currency, an old account no connection reports
  any more, a new one a connection does, and no third account with that
  fingerprint, working or ended.
  `maybeSameAs` lists likenesses short of that: both links still working, a
  different name, several candidates, or no mask with the same name and kind.
  Accounts the owner called different are in neither.
- **The guard.** `/map` and `/preview` of such an account are refused with 409
  `financial-account-looks-mapped`, and nothing is saved. A move (`moveFrom`)
  is not checked. The guard does not see an old link the user unmapped first:
  the old rows stay in the budget, and mapping the new link still adds them
  again. Replacing (below) is the way through.
- **"This is a different account."** `confirmDistinct` on `/map` or
  `/preview`, naming the account `looksLike` showed, maps the account despite
  the likeness. It is refused with 409 `financial-distinct-changed` if that
  is no longer the account the guard finds first. The map records that
  account, the one the owner saw, in the new one's sealed definition
  (`distinctFrom`), so the guard does not fire for that pair again, after a
  refresh or an unmap included. Any other lookalike is asked about on its
  own. Bank Sync
  offers it on the row's note, which until M2 also tells the owner to keep the
  old link and not import the new one when it is the same account.
- **Cost.** A refresh unseals only the account it re-sends; listing unseals
  each account once; the guard on a map unseals the account and the accounts
  mapped in that budget, not the whole profile.
- **`replaces`.** `/map` with `replaces`, the financial account that fills the
  Actual account now, unmaps it and maps this one in one transaction; refused
  with 409 `financial-replace-mismatch` unless it is another account mapped in
  this budget to the same Actual account, sharing no connection with the new
  one that still reports it (so never a sibling); 404 for another profile's
  account; 400 `invalid-financial-replacement` with `moveFrom`, or on
  `/preview` for an account mapped elsewhere in the budget. `/preview` with
  `replaces` plans the same without saving, and adds `replaced`: the old
  account's pairs in this budget (`{canonicalId, actualTransactionId}`) and
  its opening row, read before the unmap. `/map` with `replaces` may also
  take `adopt`, pairs `{canonicalId, actualTransactionId}` of the new
  account's transactions and the budget rows they take over, and
  `adoptOpening`, the old opening row. They are recorded in the same
  transaction, after the old account's links are gone. Each row must be one
  the old account's mapping held, and `adoptOpening` its opening row;
  otherwise, or for a transaction of another account, it is 409
  `financial-adoption-mismatch`. A row already held
  409 `financial-transaction-already-mapped`, and either field outside a
  replacement (a plain map or an undo) or malformed is 400
  `invalid-financial-adoption`. Replacing an investment account, or
  with one, is 409 `financial-replace-investment` on `/map` and `/preview`:
  its valuation rows (W5.1) are forgotten on unmap and not kept in the
  replacement record. Nothing is saved when any pair fails. The
  new account records, per budget, the account it replaced, that account's
  start date and its whole mapping there as stored (its opening row and
  every row link with its removal flags). Mapping the
  old account back with `replaces` set to the new one and no
  `importStartDate` undoes it, and the server puts the old mapping back
  exactly (a record from before W2.3 slice 4 M2 puts back the start date); an undo checks no siblings (a replacement within one connection is
  undone while the connection still reports the new account) and leaves no
  record of its own. The record goes when a sync first records a new row or
  opening of the new account in that budget, or applies the removal of one
  of its rows (an acknowledgement of a pair already recorded, such as an
  adopted row, writes nothing), or when the new account is unmapped there.
  An undo after that, with no record, or while another link holds a row the
  old mapping held (the new account's pending removal of an adopted row) is
  409 `financial-undo-expired`, and changes nothing. The record is sealed
  with the new account's definition, at about 190 bytes per row link
  (tested with 3,000 links, under 200 each), and is sealed again on each
  refresh while it lasts. Above 20,000 links (about 4 MB) it keeps only
  the start date: the undo then puts back the start date but not the row
  links, and `/preview` says so (`replaced.undo` is `start-date`, otherwise
  `exact`). Leaving the start date out of a plain map is 400
  `invalid-financial-date`. The plan then carries one opening for the Actual
  account, the new account's (tested, with its undo).
- **The budget side** (loot-core, W2.3 slice 4 M2b,
  `financial-sync/replacement.ts`):
  - `financial-account-preview` with `replaces` sorts the old account's
    live rows in the budget account against the new account's planned rows.
    A row that alone fits one new row (same amount, within 7 days) is taken
    over, a reconciled or split row included (decision 2). A transfer, or
    several fitting rows, is the user's choice. Old rows from the new
    account's first reported day that it does not report are kept; earlier
    ones are history. The old opening row takes the new opening when both
    have one. The summary and overlaps cover only the rest. A server without
    `replaced` gives `financial-replacement-unsupported`.
  - `financial-account-map` with `replaces` and `replacement`
    (`{adopt, opening}` from the preview) runs under the sync lock. In one
    mutation it checks each row still holds (otherwise
    `financial-adoption-changed`, nothing written), gives it the new import
    ID, and keeps a synced record of the import IDs it had
    (`big-money-replacement-<account>` preference). Then it sends `/map`
    with `replaces`, `adopt` and `adoptOpening`. A refusal puts the rows
    back. A lost answer keeps them only if the server mapped.
  - The preview's `replacement.undo` passes on the server's `exact` or
    `start-date`. The budget's own undo always restores the rows' import
    IDs; after a start-date-only undo, the old account's next sync finds its
    rows by import ID.
  - The write is two-phase, and survives a device that stops between the
    phases. The record is written with the rows as `budget-written`, and
    marked `server-confirmed` once the server answers. A `budget-written`
    record found later (at the next sync, map or undo) is settled against
    the server's mapping of the new account: if it mapped here, it is
    confirmed; if not, the rows are put back. While the server cannot be
    read, it waits (`financial-replacement-unresolved`). A refusal whose
    rows cannot be put back is `financial-adoption-not-undone`, and the next
    sync puts them back.
  - `financial-account-replace-undo` settles a half-done replacement first.
    It skips the server's step when the old account is already mapped back
    here, so an undo stopped after that step finishes with the budget's
    alone: it restores the rows' import IDs (edits, deletions and moves
    stay) and drops the record. A budget step that fails, or a lost answer
    while the server cannot be read, is `financial-undo-not-finished`, and
    trying again finishes it. On 409 `financial-undo-expired` the
    replacement stays and the record is dropped. No record is
    `financial-replacement-not-found`.
  - The record stays on the device that made the replacement
    (ARCHITECTURE_LEDGER L027): a device-local table of the budget's
    database, `big_money_replacements`, never synced, read only under the
    writing device's CRDT node. Only that device settles or undoes the
    replacement; other devices see the rows change through the sync and get
    no undo. The record holds each taken-over row's ID and previous import
    ID, under 110 bytes a row (tested). It goes at that device's first sync
    that writes a new row or opening of the new link to that account, or
    applies a removal there, as the server's undo does. A failure there is
    logged (`financial-replacement-end-failed`), and the sync still counts
    as acknowledged.
  - Order: the record is written before the rows' batch on the way in,
    and deleted only after the rows' batch has applied on the way out (the
    undo, a revert). A batch that fails leaves the record, and the next
    try finishes the job (tested by failing the batch where it applies).
  - After a reset or a download gives this device a new CRDT node, the
    records it wrote under the old node are taken on at its next sync,
    replacement or undo: a
    half-done one is settled, and a confirmed one goes (its undo is no
    longer offered). Other nodes' rows can only be this device's own,
    because the table never syncs and an exported or imported file drops
    it (tested for the export). Not covered: copying a budget folder by
    hand, or restoring a desktop backup, onto another device brings the
    table along under the same node, so both devices would act on the
    record. That is rare, and two devices sharing a node already break
    the CRDT sync itself.
  - Above 20,000 taken-over rows there is no undo: the preview's
    `replacement.undo` is `none` (one count, `keepsUndoFor`: the preview
    counts the most rows the replacement can take over, the write the rows
    it does), and the record goes once the server
    confirms. This device then never asks for the server's start-date
    undo, which without the old import IDs would let the old link's next
    sync add every row again. Below the limit, a server `start-date` undo
    is safe: the budget restores the import IDs, and the old link's sync
    finds its rows by them (tested).
  - A new import ID that is not a Big Money one is
    `invalid-financial-adoption`.
- **Not yet:** the app does not send `replaces` (M3). Replacing Actual's own
  bank sync (clearing its link fields, adopting its rows) is not built.
- **Decisions** (approved 2026-12-12 with conditions):
  - A reconciled or split row that is the only candidate for a bank row is
    adopted in a replacement, relaxing slice 1's "never adopted by default"
    for replacements only. Each shows as its own line in the preview ("stays
    reconciled" or "stays split", with any difference) and can be unticked.
  - Clearing Actual's own link fields never calls the provider. The old link
    (a GoCardless requisition, or a SimpleFIN connection) stays active at the
    provider until the owner revokes it there. For GoCardless, at the bank
    (most banks list the third-party apps they share data with), or by
    letting the access agreement run out; for SimpleFIN, by removing the
    app's access on the SimpleFIN Bridge site. M3 puts this on the screen.
  - Undo restores the import IDs, link fields, old mapping and opening
    exactly, and is offered until the first sync writes to the account.

## Identity, Versions, and Financial Meaning

Each source account/transaction alias is scoped by profile, provider, connection,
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
In a budget, each financial account maps to at most one Actual account and
refuses reassignment to a different one; each budget of the profile has its
own mapping. Several financial accounts may share one Actual account. Each
canonical transaction has at most one budget row per budget, and each budget
row at most one canonical transaction. Corrections/merge/undo need the explicit
reconciliation workflow planned in W2.2.

`projection(budgetCurrency)` returns an explicit plan:

The plan's type is the shared `LedgerPlan` contract in
`packages/loot-core/src/types/models/ledger-plan.ts`, so the server and the app
cannot drift:

- `upserts`: Actual account, financial date, signed amount in Actual's
  hundredths, stable imported ID (`big-money:<canonical id>`), original
  description, and `pending`, plus the canonical ID and any acknowledged Actual
  transaction ID. Pending transactions are planned and marked, not excluded.
- `deletions`: removed transactions in a mapped account whose removal the app has
  not yet acknowledged, with the acknowledged Actual ID when there is one and the
  imported ID either way. Listing removals by imported ID lets the app delete a
  row it wrote but never managed to acknowledge.
- `excluded`: unverified, unmapped-account, before-import-start (dated before the
  account's start date), currency-mismatch, and amount-not-representable cases,
  with reasons. The start date only keeps new rows out: a transaction already
  written to the ledger keeps following the bank when a later start date would
  exclude it, and is not deleted.

Canonical integer units are converted to Actual's fixed hundredths only when
exact and safely representable. The caller supplies the budget currency; Actual
transactions do not carry their own FX context. The plan deliberately omits
category, user payee, notes, and transfer fields so provider refreshes do not
overwrite user categorization and reconciliation.

### Several accounts in one Actual account

Since 2026-12-09 (user decision: "Multiple bank accounts can lead to 1 budget
account") several financial accounts may map to the same Actual account in one
budget; migration `1797062400000-shared-actual-accounts` drops
`UNIQUE(file_id, actual_account_id)` from `financial_account_links`. What
follows from it:

- **Mapping is per transaction.** Each planned row takes the Actual account of
  its own financial account, and each account keeps its own import start date.
- **No cross-account dedup.** Import IDs are per canonical transaction, and the
  coordinator imports with Actual's strict ID check, so two banks' rows of the
  same day and amount stay two rows, in one sync or across syncs. A
  hand-entered row with no import ID still merges into at most one of them.
- **Balances add up.** The Actual account's balance is the sum of the rows
  written from every account mapped to it, plus whatever the user entered.
  Each mapped account brings its own opening row, and the balance check
  compares the account with the sum of their bank balances (see
  [Bank balances and opening rows](#bank-balances-and-opening-rows)).
- **A transfer between two such accounts** arrives as two rows in the same
  Actual account, one out and one in, which net to zero. They are not linked
  as an Actual transfer (a transfer needs two different accounts); the user
  may delete or categorize them, and a deleted row is not brought back.
- **Another profile's leftover link** to the same Actual account (from a budget
  it no longer holds) no longer blocks a mapping. Links still come only from a
  profile that holds the budget, which every route checks.

Going back (`down`) keeps, for each Actual account, one link: a profile that
still holds the budget first, then the lowest profile and account ID. The
other accounts become unmapped. Their records and budget-row links stay, so
their rows already in the budget stop following the bank until the same
account is mapped there again.

## When a transaction first arrived

Since 2026-12-12 (architecture ledger L025, W10 M4.1), each
`financial_transactions` row holds `first_seen_at`, the server's time when
that canonical transaction was created, from migration
`1797500000000-financial-first-seen`.

- It is written on insert and never updated. A later version of the same
  transaction (pending then posted under a new provider id, an amount or
  status change, a removal) keeps it, because it is the same canonical row.
- Rows stored before the migration get the time it ran, so they are history
  and never new.
- `transactionsFirstSeenSince(since)` returns a profile's transactions that
  first arrived after `since`, oldest first, so alerts open only those
  payloads. `transactionsById(ids)` reads the given ones, this profile's only.
- `connectionsWithTransactions()` lists the connections that have delivered
  at least one transaction (from `financial_transaction_sources`, plain
  identifiers), so alerts know a bank's initial import is in.

It stays unsealed for the same reason ids and versions do: the query needs
it. What it reveals is when activity reached the server, which the
observations' versions already show in sequence; never what the activity was
(amount, merchant, account name and date stay sealed). It is the server's
arrival time, not the transaction's date: a bank's backfill of last year
arrives today.

## When each account was last collected

Since 2026-12-12 (architecture ledger L019), ingestion records when each
connection last carried each account.

- Each `financial_account_sources` row holds `seen_version` and `seen_at`,
  from migration `1797250000000-financial-account-seen`.
- `financial_source_versions` holds each connection's newest ingested batch
  version.

Rules:

- A batch carries an account when it lists it in `accounts` or rejects it
  (`rejected` with `kind: 'account'`). A carried account's `seen_version`
  moves to the batch's version.
- `seen_at` moves only when the account was read and registered. It is the
  account's own `observedAt` when the source gives one (Plaid: when
  `/accounts/get` last stored it), else the batch's. An unreadable account
  keeps its last date and is not called missing.
- An older batch arriving late changes nothing.

`accountList` gives each account `collections`, one entry per connection:
`{ provider, connectionId, seenAt, missing }`.

- `missing` is true when that connection's newest batch did not carry the
  account. A batch with no accounts at all marks every one of them.
- Plaid builds each batch from the Item's stored accounts, which each
  `/accounts/get` replaces. An account Plaid stops returning therefore drops
  out of the next batch.
- Rows from before the migration have no version. They give `seenAt: null`
  and are not missing until a batch carries them.
- A batch must list every account the connection still has, or set
  `accountsComplete: false`. Plaid and Venmo leave it at the default, true;
  Venmo always lists its one wallet. A batch marked incomplete dates the
  accounts it lists but does not move the connection's newest version, so
  it flags nothing.
- Migration `1797330000000-financial-account-seen-backfill` marks, once, the
  Plaid accounts Plaid had dropped before dates began. A Plaid account source
  that is still undated, whose Item is held but no longer has the account
  record, gets version 0, and its connection gets a version row. It shows as
  `! not in the last refresh` with no date. A removed Item's accounts are
  left alone. The code is `plaid/account-seen-backfill.ts`, so `financial/`
  stays provider-free.

## Balance history

Since 2026-12-15 (for W9.1), ingestion also keeps what each source said an
account held on each day, in `financial_balance_history`, from migration
`1797800000000-financial-balance-history`. `financial_account_balances` holds
only the latest balance, and a loan or card has no other record of its past.

- One row per account, source and day. The day is the UTC day of the
  balance's as-of time, so a balance the bank dated last week is recorded
  for that day, not for the day it was read. The amount is sealed; day, version
  and as-of time are plain.
- A later batch replaces the same day's balance; an older version never does.
  A retry writes the same value again.
- A source that stops reporting a balance, or sends one that is rejected,
  changes nothing already recorded.
- Plaid's balances can be cached. Without its `last_updated_datetime`, the
  as-of time is when the server fetched the balance, so the day says when it
  was read, not when the bank last changed it.
- Investment accounts have no rows here, even when a source reports a balance
  for one: their past is in the holding snapshots (see
  [Portfolio](#portfolio)). One whose holdings were never read has no history
  anywhere.
- It starts empty, and the next refresh records each account's first day. Days
  before that, and days with no refresh, have no row. They are unknown or
  carried forward by the reader, never zero.
- Rows are deleted with their account, but disconnecting deletes only the
  `plaid_*` rows, so a disconnected account keeps its history. An account
  linked again is a new financial account, and both can have a balance for the
  same day. Nothing joins them here: a reader must end or join replaced and
  disconnected accounts, or it counts the money twice.

`balanceHistory()` returns one balance per account and day, sorted; when
several connections report the same day, the one updated last wins. No route
serves it yet: it ships with the app screen that reads it (the wealth home).

## Bank balances and opening rows

W2.2's first slice (since 2026-12-11; plan in `plans/w2-2-reconciliation.md`,
user decisions D1–D4 there). Ingestion keeps the latest balance each source
reported for each account in `financial_account_balances` (one row per
account and source, amount sealed, `version` and `as_of` plain). A batch at
an older source version never replaces a newer balance. When an account is
seen through several connections, the plan uses the balance updated last.

The plan adds two lists (optional in `LedgerPlan`, so an older server's plan
still applies):

- `openings`: for every financial account mapped in the budget that has a
  usable balance, one row with import ID `big-money:opening:<account id>`,
  payee "Starting Balance", amount = bank balance − the posted rows the plan
  imports for the account (`upserts` that are not pending), dated on the
  start date or the earliest planned row, whichever is earlier (for all
  history with nothing imported, the day of the balance). Planned rows plus the
  opening add up to the bank's balance. Pending rows are left out on both
  sides, because Plaid's `current` is the posted balance for most accounts.
- `balances`: one entry per Actual account with a mapped financial account,
  sorted by account: `bankBalance`, the sum of their balances in hundredths,
  and `asOf`, the oldest of their as-of times. Both are null when any of them
  has no usable balance, listed in `unavailable` with a reason
  (`balance-unknown`, `currency-mismatch`, `amount-not-representable`).
  An investment account's balance and opening come from its holdings, not
  its cash balance (W5.1 M2; see
  [Tracking accounts](#tracking-accounts)); servers before M2 sent
  `not-a-cash-account` for it and no opening. The app sets `on-budget` for
  an investment account whose budget account is on budget.

The coordinator (`financial-sync/openings.ts`) applies openings like bank
rows, with the same ownership (user decision D1, "follow until reconciled"):
the bank owns the amount and date, so the row follows the computed figure as
older history arrives after Link or the start date changes; the user owns
payee, category and notes; a reconciled opening never changes; a deleted one
is not brought back; a split one keeps its amount. An opening is added:

- only to an account with no row of the user's own: no live top-level row
  without a `big-money:` import ID (decision D2). Such an account keeps its
  own starting balance and the balance check shows any difference. Once an
  opening exists it keeps following, whatever the user adds later;
- not when the server already knows a row for the opening that this budget
  lacks (held `missing-row`): another device wrote it, and this budget has not
  received it yet. This holds for an account with no bank rows too (a loan, a
  quiet savings account);
- not while the plan lists a bank row for the same budget account that the
  server has acknowledged and this budget lacks (held `missing-row`), which
  covers a device whose opening acknowledgement has not reached the server;
- not at all when it would be 0;
- directly with `db.insertTransaction`, as Actual writes a new account's
  starting balance: Actual's Starting Balance payee, on budget its income
  "Starting Balances" category, cleared, `starting_balance_flag` set. No rule
  or fuzzy match runs on it.

Openings are found by import ID and acknowledged like bank rows (since the
coordinator's review, 2026-12-11): the acknowledgement's `openings` list
records the row in `financial_account_links.opening_transaction_id`, one row
per opening per budget, a row never holding both an opening and a
transaction. The plan's opening carries it as `actualTransactionId`. A row
found holding an opening the server has no row for is acknowledged, even when
the user deleted it, so no device writes another. When two devices each
wrote an opening before either was acknowledged, the acknowledged row wins
wherever it is found, and the other is left alone; a budget copy that has
only the other row holds the opening as `duplicate-rows` until the
acknowledged row syncs in. Unmapping deletes the
link and the row ID with it; after mapping again the row is found by import
ID wherever it sits and acknowledged again. The sync result reports
`openings: {added, updated, held}` apart from `held`: an opening held because
the account has its own history (`own-history`) or because the user deleted
it is the user's choice, not a conflict, and raises no warning. Own history
is read after the bank's rows are added (since 2026-12-12, M4 review): a
hand-entered row Actual's import merged then carries the bank's import ID, so
the opening is written in the same run. Read before, it was held until the
next sync, and the balance check in between offered an adjustment of the
opening's amount that, once taken, would have kept it out for good.

**Balance check.** After the writes, the coordinator sets each entry of
`balances` against the budget account: `budgetBalance` is the sum of its live
non-parent rows that are not pending (a split line follows its parent's
pending flag), `pending` the sum of the pending ones, and `difference` is
`budgetBalance − bankBalance` (null without a bank balance). The result
carries them as `balances`. A difference comes from rows the user deleted, changed or entered,
held rows, an account with its own history, or an institution whose current
balance includes pending.

**On screen** (W2.2 PR 2, `financial-sync/bank-balance.ts`). Each sync keeps
every `balances` entry in the budget, in the synced preference
`bank-balance-<account id>` (bank balance, as-of time and unavailable
reasons; JSON), and copies the amount to the account's `balance_current`,
which Actual's reconcile offers as "Last Balance from Bank". An account the
plan no longer compares loses both; a plan with no `balances` (an older
server) changes neither. Mapping, mapping to a new account or unmapping a
bank account forgets both at once, on success, for the account it left and
the one it now fills (the handlers ask the server where it was mapped
first). An account whose Starting Balance the sync held as `missing-row` or
`duplicate-rows` (another device wrote it and this copy does not have it
yet) is stored with `openingWaiting`. The `financial-balance-check` handler sets the kept
bank balance against the budget as it is now, so the check follows the
user's edits without a request, and reports `openingFollows` when a live,
unreconciled Big Money opening row is in the account. The account page
(desktop header and phone, under the balance) shows "Matches the bank", the
difference with both figures and the as-of date, pending totals left out, or
why the bank balance is unavailable. Where no opening follows (D2: an
account with its own history, or a reconciled opening), it offers "Add an
adjustment": Actual's reconciliation transaction for the difference, dated
today, cleared, through the rules. Where one follows, no adjustment is
offered (the next sync would count it twice) and the page says that the
Starting Balance follows the bank until the account is reconciled, that a
hand edit is put back at the next sync, and that reconciling while a posted
transaction is still on its way keeps it in the Starting Balance. While
`openingWaiting` holds and no opening is here yet, the page says it is
waiting for another device and offers no adjustment: an adjustment would
stay wrong for good once that opening arrives and follows. A failed
adjustment raises an error notice; one adjustment is added per difference
and bank balance, however often the button is pressed.

Known limits:

- Plaid balances are cached and can be older than the transactions. Without
  Plaid's own update time, `asOf` is when the record was last stored, which
  can be later than the balance, so a fresh opening can be off until Plaid's
  cache catches up (it then follows).
- Two devices that both write an opening before either acknowledgement
  reaches the server end up with two rows; the next sync holds them as
  `duplicate-rows`, as for bank rows written at the same moment.
- Plaid's balance can already include a posted transaction that
  `/transactions/sync` has not delivered. Until it arrives, the opening
  absorbs it, and reconciling the account in that window freezes the opening
  at that amount; the transaction then shows as a difference.
- A Starting Balance the user edits by hand (amount or date) without
  reconciling is put back to the bank's figure at the next sync (D1). The
  account page says so.
- After the bank account is mapped to another budget account, its opening
  stays in the old account and keeps following, like its bank rows (L012),
  and the new account gets none. `coordinator.test.ts` covers this.
- A transfer the user makes from a bank row to another mapped account puts a
  counterpart row without a Big Money import ID there, which counts as the
  user's own history if that account has no opening yet.
- Removing a connection keeps its accounts' last balances. While such an
  account stays mapped, its opening and bank balance use that balance, and
  only its aging `asOf` shows it is stale.
- A following opening absorbs a transaction the bank never reported until the
  account is reconciled; after that such a gap shows as a difference.
- A hand-entered row in a new account before its first opening is written
  counts as the user's own history, so no opening is added there.

## Transfers

Money moving between two of the user's own accounts arrives as two bank
transactions: an outflow in one account and an inflow in the other. The
server matches them (`financial/transfers/`); the coordinator links the two
rows as one Actual transfer.

**Matching** runs at the end of every ingestion, over the whole profile, in a
pure function (`transfers/detect.ts`). It reads all of the profile's
transactions and matches each time, so its cost grows with the profile's
history; a window on the dates read is the remedy when that shows. A pair is
two verified, posted transactions in two different financial accounts, same
currency and scale, amounts exactly opposite, at most 5 calendar days apart
(`TRANSFER_WINDOW_DAYS`, D5). When exactly one side is in a wallet account
(`type: 'wallet'`, such as Venmo), whose bank side can post a week later,
a pair 6 or 7 days apart (`WALLET_TRANSFER_WINDOW_DAYS`, W2.2 slice 3
decision 2) also counts, but only when neither row has a candidate within 5
days and the wide pair is the only 6 or 7 day pair for both rows (counting
every such pair, whatever its rows' nearer candidates), so a weekly series
of equal payments still pairs each with its own week. A wide pair already
matched (linked or proposed) stays a candidate: a nearer row that arrives
later turns its link back into a proposal and leaves it in review, rather
than linking the new row in its place. Pending transactions wait until they post. Two
equal charges never pair. Each outflow takes the nearest candidate (an automatic
link already on record first; proposals are ranked afresh), and each transaction is in at most one live match.

A pair is **linked** without asking only when all of these hold:

- it is unique: neither side has another candidate;
- something besides the amount says both sides are a transfer: each side's
  source category (`transferHint`: Plaid's `TRANSFER_IN`, `TRANSFER_OUT` and
  credit-card payment) or description ("transfer", "xfer", "payment") says
  so, or one side's description names the other account. One side alone is
  not enough: a friend's repayment marked as a transfer and a card charge of
  the same amount days later would pair, and the charge would leave the
  spending;
- no source says a side is not a transfer (`transferHint: false`), unless
  the pair is a wallet's own transfer leg (`transferHint: true`) and a side
  whose description names the wallet account: the wallet's receipt says
  where the money went, whatever category a bank gives its debit (W2.2
  slice 3 decision 1). Such a pair is linked on that alone, if unique;
- neither row was in a link the user undid.

Anything else is **proposed** for review (D3) in the review queue (see
[The review list](#the-review-list)). Evidence (amount, date gap, signals,
uniqueness) is sealed with the match.

Statuses: `proposed`, `linked`, `rejected` (the user said no; the pair is
never matched again) and `dissolved` (the transactions no longer pair: a side
was removed, its amount or date changed, or a proposal lost its candidate;
the pair may match again). An automatic link is checked again at each
ingestion and goes back to proposed when it stops qualifying, for example
when a second candidate posts later. A link the user confirmed stays while
its sides still pair. The revision goes up with each change of status.

Storage: `financial_transfer_matches` (one row per pair; unique indexes keep a
transaction in one live match) and `financial_transfer_applied` (what each
budget last reported doing with a match, at which revision, and when),
migration `1797240000000-financial-transfers`.

**In the plan:**

- `transfers`: each linked match whose two transactions are both planned for
  this budget, in two different budget accounts. Two bank accounts that feed
  one budget account cannot hold a transfer (D4); the match is kept for the
  review list. `linkedHere` says a device of this budget reported the link at
  this revision; `linkedAt` is when the last such report arrived.
- `unlinks`: every other match of the budget's accounts, until the budget
  reports it undone at its revision. It is listed even where no link was
  reported, because a device may have linked it and lost the report; only
  the budget can tell.

**The link record.** Each link the budget makes is recorded in the budget as
a synced preference, `transfer-link-<match>`. It holds the match's revision
and each row's payee and category from before the link. It is written in the
same change as the link, so it reaches other devices with the link, survives
a sync reset and a backup, and tells a link of this revision from an older
one (`financial-sync/link-record.ts`). An undone link sets it to null:
synced preferences cannot be deleted. The coordinator undoes only links it
recorded, so a transfer the user made by hand stays as they made it.

**In the budget** (`financial-sync/transfers.ts`, inside the sync's
mutation):

1. Before any bank row changes:
   - **Unlinks.** For each unlink this budget recorded, the rows that still
     point at each other lose the transfer and get back their payee and
     category from before. The record is cleared and the unlink is reported
     `unlinked`.
   - **Links the user undid.** A transfer recorded at its current revision
     whose rows no longer point at each other was undone by the user (a new
     payee on one row, or a deleted side). The rest is undone, the record
     cleared, and `unlinked-by-user` reported; the server rejects the match,
     and detection never links either row on its own again.
2. The bank rows are written as before. Updates to a row linked to another
   bank row skip Actual's transfer hooks, which would copy the change (amount,
   payee, notes) onto the other bank row.
3. After the writes: each transfer is linked the way "Make transfer" does,
   and recorded.
   - Each row gets the other account's transfer payee and `transfer_id`. The
     category is cleared when both accounts are on budget or both are off
     budget.
   - Not linked, and reported in `transfers.held`:
     - a reconciled or split row (`reconciled`, `split`);
     - a missing or deleted row (`row-missing`);
     - a row already in another transfer (`linked-elsewhere`);
     - for an automatic match, a row with a category (`categorized`, D3).

**Actual's transfer hooks** (`transactions/transfer.ts`) never delete or move
a bank row (`imported_id` starting `big-money:`, not an opening row). When the user undoes a
transfer, or deletes one side, a bank row on the other side stays, unlinked,
with its payee and category from before the link (else the bank description
and no category). When the user makes one side a transfer to a third
account, the bank row stays in its own account; it never takes the other
row's amount or notes. Otherwise the bank check of its account would show a
difference. When the amount of a row linked to a bank row changes, the two
no longer cancel out, so the transfer is undone: the bank row gets back its
payee and category, and the edited row keeps its amount with no payee. The
category is cleared as for any transfer.

The coordinator's own writes go straight to the rows. The report
(`transfers` in the acknowledgement: `linked`, `unlinked`,
`unlinked-by-user`, with the revision) is recorded with the rest of the
acknowledgement or not at all. A report for an older revision changes
nothing, and one for a match that no longer exists (a side the bank removed
for good) is skipped. Both sides must be in the reporting budget.

**Several devices.** A transfer or unlink that a device of this budget
reported linked, but that this copy has no record of at the current
revision, is held as `link-on-its-way`: its link has not arrived here yet.
For a transfer, the wait ends after `LINK_WAIT_MS` (2 days) from the report:
that device may never sync its changes (it was lost, or a backup from before
the link was restored), and this device links the transfer itself, which
writes the same values a late arrival would. An unlink waits with no limit:
reporting it with nothing undone would leave the link in place, with a
category cleared, if it arrives later. The server lists it until a device
that has the link undoes it.

### The review list

The **Transfers** section of the review queue (`/review`, above the rows
that need a category; `components/review/TransferReviewSection.tsx`) lists
what the user can decide about transfers in the open budget:

| Row                                       | Shows                                | Actions                                      |
| ----------------------------------------- | ------------------------------------ | -------------------------------------------- |
| A proposal                                | `? transfer` (Bullion)               | Link, Not a transfer                         |
| A link held because a side has a category | `? has a category` (Bullion)         | Link anyway, Not a transfer                  |
| A link held for another reason            | the reason, dimmed                   | Not a transfer                               |
| A link from another device not here yet   | `waiting for another device`, dimmed | none: it arrives with the next sync          |
| A pair inside one budget account (D4)     | `? within one account` (Bullion)     | Categorize both, Delete both, Not a transfer |
| The same, with a side reconciled or split | the reason, dimmed                   | Not a transfer                               |
| An automatic link from the last 30 days   | `linked automatically`, dimmed       | Unlink                                       |

Rows needing a decision come first, then held links, then recent links, each
newest first. The 30 days count from when the budget reported the link
(`linkedAt`), not the bank date, since a history load links rows years old.
A link the user confirmed is not listed. The section is hidden
when the financial server does not serve the budget.

**The routes.** `POST /financial/transfers` (`{}`) returns the budget's
`TransferReviewEntry` list: each proposed match, and each linked match the
user has not confirmed, whose two sides are both mapped to this budget
(pairs inside one budget account included). `POST /financial/transfers/decide`
takes `{matchId, revision, decision}`, where the decision is `{kind: 'link'}`,
`{kind: 'reject'}`, or `{kind: 'restore', status, decidedBy}` for Undo. The
user decides (`decidedBy: 'user'`). The revision goes up whenever the status
or the decider changes, so "Link anyway" on an automatic link is a new
revision too. A revision that
is no longer current is refused with 409 `financial-transfer-changed`, so a
decision made on an old list never lands; Undo is refused (409
`financial-transfer-decision-not-allowed`) unless the user made the last
decision, and with 409 `financial-transfer-conflict` when a side has since
joined another match. A match outside the budget answers 404.

**In the app** (`financial/app.ts`): `financial-transfer-decide` sends the
decision and then applies the plan with no bank refresh, so the budget links
or unlinks at once. When that apply holds the change (for example a side is
reconciled), the screen says it lands at the next sync.
`financial-transfer-combine` handles D4. It takes the rows from the server's
match and this budget, not from the screen, and refuses unless both are
still in one account and neither is reconciled or split. It decides the
match `link` on the server (which takes it out of the plan's unlinks and the
list), then gives both rows one category or deletes both, asking first. If
that budget change fails, it restores the match as it was, so the pair stays
listed; if the restore fails too, it logs it and says so
(`financial-transfer-restore-failed`). Undo reaches the decisions of this visit, newest first; a combine has
no Undo and clears it.

**Undoing "Link anyway".** Undo puts back the automatic link at a new
revision. The rows are still linked, with the record of the user's link,
whose saved rows have a category. An automatic link over a category waits
for review, so `linkTransfers` undoes it: the rows get back their payee and
category, the record is cleared, the link is held as `categorized`, and the
budget reports `unlinked` at that revision. The server records an `unlinked`
report for a linked match too, so a later "Not a transfer" is not held as a
link on its way. A pair reconciled since the link keeps it.

Known limits:

- Links a user makes by hand between two bank rows are not recorded on the
  server.
- One synced preference per match that was ever linked stays in the budget
  (set to null once undone).

### Funding matches (wallets)

A **funding match** pairs a card or bank outflow that names a wallet
account with a wallet row the source could not settle on its own
(`plans/w2-2-wallets.md`, W2.2 slice 3; L022). It is a transfer match with
`funding` in its evidence, found after ordinary transfers, from the rows
they left, within 7 days:

- **card**: the wallet row is a card-funded payment's `unverified` funding
  leg (+X, `transferHint`) whose payment is verified (a receipt with no
  transaction ID leaves the payment unverified, and gets no card match),
  and the card's charge is X plus a fee with 0 < fee ≤ 3% of X + 1¢
  (`CARD_FEE_PERCENT`). The fee is always the charge less X as the rows
  now are: an amended row updates it, and one past the bound dissolves the
  match;
- **unstated**: the wallet row is an `unverified` payment (−X) with no
  funding leg, and the bank row is exactly −X.

A funding match is always **proposed**, never linked without the user.
While it is linked, the plan's `walletRows` lists the rows it derives in
the wallet (`big-money:funding:<match>` at the charge's amount, which the
transfer's in-side names; `big-money:fee:<match>` for a card's fee;
`big-money:payment:<match>` for an unstated payment), and the transfer and
unlink entries carry `funding`. The source's own unverified row is never
written, and reading the sources again changes none of the derived rows.
In the budget (`financial-sync/wallet-rows.ts`), each derived row has a
row ID taken from its match (`wallet-<match>-funding|fee|payment`), as a
refund's lines do. Two devices that write it write the same row, which
the sync merges. A synced preference, `wallet-rows-<match>`, records the
link revision at which the sync last wrote the rows, and the rows the
sync itself deleted since then. A match that leaves the plan for a sync
and comes back under the same link therefore gets back the rows the sync
deleted, while a row the user deleted stays deleted. Synced preferences
cannot be deleted, so a dissolved match's marker stays. Each sync runs these steps in one mutation:

1. After the transfers and refunds that no longer stand are undone, and
   before any bank row is written, delete every derived row the list no
   longer names.
   - A reconciled one is kept and reported (`locked`).
   - A row still linked to a bank row (its match left the plan with nothing
     to undo) first gives that row back its own payee and category, and the
     match's link record is cleared, so a match that comes back is linked
     again rather than taken for one the user undid.
2. After the bank rows are written, decide for each listed match whether
   its link will be made, before writing anything. A link that already
   stands is never held. Otherwise it is held, with no rows written, in
   these cases:
   - the wallet account is closed or not in the budget
     (`account-unavailable`);
   - a live row with one of its import IDs has another row ID, which no
     sync wrote (`duplicate-rows`);
   - another device linked it and this budget has not received its rows
     (`link-on-its-way`, for as long as a transfer would wait);
   - the user deleted the leg under this link;
   - the charge is missing, or the charge or the leg is reconciled, split
     or in another transfer.
3. If the link will be made, write each listed row. A row the user deleted
   under this link stays deleted (`deleted-by-user`). One the sync
   deleted, or deleted under an earlier link, is written again as the same
   row, whole: a split the user made and then deleted comes back as one
   row (`is_parent` cleared), and its lines stay deleted.
4. Bring each listed row the budget has to the plan's amount and date,
   without Actual's transfer hooks, so the charge follows its own bank. A
   reconciled or split row is never changed (`locked`, `split`).
5. Link the transfer like any other.

Derived rows count as bank rows to Actual's transfer hooks, so deleting
either side of the link keeps the other. A sync that stops before its
report finds the rows by import ID on the next run. A user's link
stays while the pair still qualifies; a rejected pair is never proposed
again.

**In the review queue.** `transferReview` lists a funding match while it
is proposed, with `funding.wallet`: the payment as the source reported it
(for a card, the payment the leg funds, not the leg). Its in-side is the
leg the link would write, which is not in the budget yet. The budget
(`reviewTransfers`) shows it once the charge is in the budget: the card
or bank charge, the wallet payment, and the fee. A card's fee is the
charge as the budget has it less the payment, which is what Link writes,
so a bank amendment that reaches the budget before the server detects
again shows the new fee; past the card bound the row is not shown. The
Transfers section shows it as "? funds a <wallet> payment", with the fee
first in the description line, the charge as the amount, and **Link** and
**Not a match**. Both go through `/transfers/decide` like any transfer,
and **Undo** restores the proposal. A linked funding match leaves the
list: unlinking is done in the account, by unlinking the transfer.

**Accepted trade-offs** (coordinator, 2026-12-12):

- The marker is one synced preference, so two devices that change it
  before syncing keep the last write whole. The worst case is a row
  written again that one device's sync had deleted, or one held as the
  user's deletion that the other's sync made.
- A device that was lost, with rows it wrote and never synced, cannot be
  reconciled: the next device writes the rows again under the same IDs,
  which the sync merges if the lost device ever comes back.
- A row the sync deleted stays in the marker's `syncDeleted` until the
  rows are written again. If the user brings such a row back with
  Actual's undo and then deletes it again with redo, it still counts as
  the sync's deletion, so the next write under that link brings it back.

## Refunds and repayments

A refund from a shop, or a friend paying back their share of a dinner, is an
inflow that pays back an earlier purchase. The server matches them
(`financial/refunds/`); in the budget, the inflow takes the purchase's
category, so the purchase nets out where it was spent
(`plans/w2-2-refunds.md`, W2.2 slice 2). Milestones 2 and 3 are the server
and the budget; milestone 4 is the review queue.

**Matching** runs at the end of every ingestion, after transfer matching, in
a pure function (`refunds/detect.ts`). Only verified, posted, non-zero rows
count. An outflow with `transferHint: true` is never a purchase. A purchase
comes on or before its inflow, and an inflow is never more than the purchase.

- A **refund** is an inflow from the purchase's counterparty (same
  `entityId`, else the same name ignoring case and runs of spaces)
  within 90 days (`REFUND_WINDOW_DAYS`).
- A **reimbursement** is an inflow from a person within 60 days
  (`REIMBURSEMENT_WINDOW_DAYS`) that is the whole purchase or an exact 1/n of
  it for n from 2 to 6 (`MAX_SHARES`), to the cent either way. Other amounts
  are left to the user ("Pays back…").
- A **refund with no counterparty** (the source names no one for the
  inflow) is matched only when the source calls it a refund
  (`refundHint`) and it has exactly one purchase in the same account of
  exactly its amount within 90 days. It is always proposed, never linked.
  Without the refund signal, or with no such purchase or several, it is
  left to "Pays back…".

Each inflow is in at most one live match; a purchase may be paid back by
several, up to its amount. Candidates rank known links first, then refunds
before reimbursements, whole amounts, nearer dates. A match is **linked**
without asking only when it is a refund of the whole purchase, the only
candidate, in the same account, from the same counterparty, and the source
calls the inflow a refund (`refundHint`), and the user has not undone a link of that inflow. Anything
else is **proposed**. Statuses and revisions work as for transfers:
`proposed`, `linked`, `rejected` (never matched again), `dissolved`. A link
the user made stays while both rows still qualify, even outside the window.

**A purchase is never paid back by more than its amount:**

- **Links hold their place.** An automatic link that is still a candidate
  stays linked, like a transfer's: the budget has applied it. Another inflow
  is a candidate for a purchase only if it fits what the purchase's links
  leave, so a purchase refunded in full takes no new candidates. A later
  credit from the shop is matched to another purchase with room, or to
  none. Unlike a transfer's, the link also stays when a second purchase it
  could belong to appears later (a backfill, say): both are at the same
  merchant, so the category hardly changes, and undoing an applied refund
  would churn the budget (coordinator, 2026-12-12).
- **Proposals fit what is left.** A purchase's proposals together fit what
  its links leave. When the user's links fill it, its proposals are
  dissolved. Detection runs again after every decision and pick.
- **A purchase revised down** may no longer cover the user's links. The
  newest (by inflow date) are taken back until the rest fit. Each goes back
  to detection: proposed again (`decidedBy: source-changed`) if it still
  fits, otherwise dissolved. Either way it leaves the plan's `refunds`, so
  the budget gets its undo.

**With transfers** (decision 7): transfer matching leaves the rows of a
linked refund alone, and refund matching leaves rows in a live (proposed or
linked) transfer alone.

Storage: `financial_refund_matches` (one row per pair; a unique index keeps
an inflow in one live match) and `financial_refund_applied` (what each
budget last reported, at which revision), migration
`1797326400000-financial-refunds`. Evidence (amounts, share, date gap,
signals, uniqueness) is sealed.

**In the plan:**

- `refunds`: each linked match whose two rows are both planned for this
  budget. `appliedHere` says the budget reported it applied at this
  revision.
- `refundUndos`: every other match whose rows are in this budget, until the
  budget reports it `unapplied` at its revision, for the same reason as
  transfer unlinks.

The acknowledgement takes `refunds: [{ matchId, revision, outcome }]`, with
`applied` or `unapplied`; it is optional, so older apps still work.

**The routes.** `POST /financial/refunds` (`{}`) returns the budget's review
list: proposals and automatic links whose rows are mapped in it.
`POST /financial/refunds/decide` takes `{ matchId, revision, decision }` as
for transfers (`link`, `reject`, `restore`), and answers 409
`financial-refund-changed` for a stale revision, and 409
`financial-refund-over-purchase` when a link or a restored link would pay
the purchase back by more than its amount.
`POST /financial/refunds/pick` takes `{ purchaseId, inflowId }`: the user's
"Pays back…". It links the pair as the user's, a refund when the
counterparties match and a reimbursement otherwise, and rejects any other
live match of the inflow. The answer is the match with `undo`, the steps
that take the pick back (see Undo, below). It answers 409 `financial-refund-over-purchase`
when the inflow is more than what the purchase's links leave, and 409
`financial-refund-pick-not-allowed` when the rows are not both settled, the
inflow is not an inflow paying back an outflow, or a row is in a live
transfer.

**In the budget** (`financial-sync/refunds.ts`, inside the sync's mutation:
`undoRefunds` before the bank rows are written, `applyRefunds` after
transfers are linked):

- **Applying.** A listed refund gives the inflow the purchase's category. A
  full refund of a split purchase becomes a split mirroring it, line by
  line. The shares are those of `mirrorLines`, which rounds like Actual's
  split Distribute (each floored to the cent, the leftover cents one at a
  time to the lines in order); for a full refund they are the purchase's
  lines exactly. No bank row is added or deleted, and no amount changes.
  A mirrored line's id is the match and the line's place
  (`refund-<match>-<n>`), so two devices applying the split write the same
  rows, whichever version of the purchase each saw, and the sync merges
  them rather than doubling the split. Lines are written over in place (a
  live line keeps the user's notes; one brought back is reset), and lines
  past the end of the mirror's record are removed.
- **The refund record.** A synced preference per match,
  `refund-link-<match>`, written in the same change: the revision, the
  inflow's category before, and what was applied. It tells a hand edit
  from what the coordinator wrote, and gives the category back on undo.
- **Following.** While the inflow holds what was applied, it follows the
  purchase: a recategorized purchase, or a changed split, is applied again.
  Once the user changes the inflow by hand it is theirs, held as
  `categorized-by-you`, and an undo leaves it alone. Following stops, held,
  when the inflow has since gone off budget or into a transfer; a reconciled
  inflow keeps what it has.
- **A changed bank amount.** The sync holds a bank amount change on a split
  row, so before the bank rows are written a mirror whose inflow the bank
  has changed is taken away (reported `unapplied`). That happens only when
  the sync would write the amount if the row were not split (its own
  decision: an open account, not reconciled, the row tied to the bank's);
  otherwise the mirror stays and the amount waits with it. The new amount lands,
  and the match is applied as a new one: mirrored again when it is a full
  refund, otherwise held `split-partial`.
- **A user match that becomes automatic** at a new revision, over a
  category the inflow had, gives the inflow back that category and is held
  `categorized`, as for transfers.
- **Held:**
  - `row-missing`;
  - `reconciled` (the inflow);
  - `off-budget` (nothing nets out there, and it never becomes a split);
  - `linked-elsewhere` or `split` (the inflow is a transfer or a split
    already);
  - `purchase-uncategorized`;
  - `split-partial` (a partial refund of a split purchase: the user picks);
  - `categorized` (an automatic match over a category the inflow has; a
    match the user made is applied over it, and Undo gives it back);
  - `applied-on-its-way` (another device applied it and this copy has not
    received that yet; up to two days, as for transfers).
- **Undo** runs before the bank rows are written, so a new match on the
  same inflow sees it undone. Each `refundUndos` entry gives the inflow
  back its category (and takes away a mirrored split) when it still holds
  what was applied, then clears the record and reports `unapplied`. A
  reconciled inflow is held instead, as for applying: the user settled it
  as it is, and the server lists the undo until it is unreconciled. An
  entry with nothing of this budget's applied is reported at once.
- **Reports.** `applied` when the budget first applies a match at a
  revision, and `unapplied` after an undo. A held match is not reported;
  the plan lists it again at the next sync. The sync result counts
  `applied`, `followed` and `unapplied`, and lists what is held.

Known limits:

- Venmo request-settled evidence (a request the user sent, then paid) is not
  read yet. Reimbursement proposals rest on a person counterparty and an
  exact share.
- Plaid names people only in free text, so a repayment through a bank
  transfer has no person and is not proposed; "Pays back…" covers it.

**In the review queue.** The **Refunds and repayments** section of `/review`
(`components/review/RefundReviewSection.tsx`, below Transfers) lists the
budget's refund matches from `financial-refunds-review`. That handler reads
each server entry's state from the budget's rows, as transfers do
(`reviewRefunds`):

| Row                                            | Shows                                                  | Actions                                  |
| ---------------------------------------------- | ------------------------------------------------------ | ---------------------------------------- |
| A proposal                                     | `? refund` or `? pays back` (Bullion)                  | Match, Not a refund (or Not a repayment) |
| An automatic match held over a category        | `? has a category` (Bullion)                           | Match anyway, Not a refund               |
| A match held for another reason                | the reason, dimmed                                     | Not a refund                             |
| One another device applied, not here yet       | `waiting for another device`, dimmed                   | none                                     |
| An automatic match applied in the last 30 days | `in <category>` (or `split like the purchase`), dimmed | Unmatch                                  |

Each row shows who paid, and the purchase it pays back: whose, its date and
amount, and for a repayment its share (`half of …`). A match the next sync
applies, or one the user decided, is not listed; the 30 days count from
`appliedAt`. Decisions go through `financial-refund-decide`, which sends
`/refunds/decide` and then applies the plan with no bank refresh. Undo
restores the status and decider the match had. The section is hidden when
the financial server does not serve the budget.

**Pays back…** is on money in in the category queue that came from the
bank (a `big-money:` import ID that is not an opening balance), not on a
split's part. It opens inline under the row, as a split does, and lists the
purchases from `financial-refund-candidates`: posted bank outflows in
on-budget accounts, of at least the inflow's amount, up to 90 days before
it (`PICK_WINDOW_DAYS` in `shared/refunds.ts`, the wider of the two
windows), not in a transfer and not opening balances. The whole purchase
comes first, then even shares (½ to ⅙, as the server counts them), then any
other part; newest first within each, then by the server's ID; eight are
shown. Picking one sends `financial-refund-pick`. It turns the two budget
rows into the server's IDs (their import IDs; a row that did not come from
the bank is refused with `financial-refund-not-bank-row`), records the pick
with `/refunds/pick`, and applies the plan. The list does not know what is
left of a purchase: one already paid back in full is listed, and the server
refuses it (409 `financial-refund-over-purchase`, shown as "already paid
back in full").

**Undo.** `/refunds/pick` answers the match with `undo`: the decisions that
take the pick back, in order (`RefundUndoStep`, at the revisions the pick
left). The picked match comes first: restored as it was, or rejected when
the pick made it. Then each match the pick took the inflow from is restored
as it was, so a proposal it replaced comes back. A pick of a pair the user
had already matched changes nothing and has no steps, so no Undo. A
decision's Undo is one step that restores the status and decider it had.
`financial-refund-undo` sends the steps with `/refunds/decide` in order and
syncs once. A refused first step changes nothing and is the error; a
refused later step stops there, the steps before it stand, and the message
says the replaced match stays as it is. An Undo the server refuses as
changed, gone, in conflict or not allowed is dropped from the stack, so the
ones before it still work (the transfers section does the same).

Decide, pick and Undo return why the budget held the match, if it did (from
the sync's `refunds.held`). A user's match is not listed, so the message
says it in a sentence instead: "Matched. Its category stays as it is for
now: the purchase has no category." After an Undo back to an automatic
match over the inflow's own category, the budget gives that category back
and the message says the match waits for the user again.

## Ledger Coordinator

The coordinator runs in the app (`packages/loot-core/src/server/financial-sync/`)
and is driven by the `financial-sync` handler in
`packages/loot-core/src/server/financial/app.ts`. One run:

1. Refreshes every Plaid connection of the budget (`GET /plaid/items`, then
   `POST /plaid/items/:id/transactions` one at a time). A server without Plaid,
   a list failure, or one failed connection is reported and does not stop the
   run: the plan reflects whatever the server already stored.
2. Reads the plan: `POST /financial/plan` with `{ budgetCurrency }` (USD until
   budgets have a currency setting). A failure here changes nothing.
3. Applies it with `applyLedgerPlan(plan, acknowledge)`:
   - `decideSync(plan, rows, openAccounts)` is pure. Given the plan, every
     budget row that carries one of its import IDs (deleted rows included), and
     the budget's open accounts, it returns rows to add, bank-field updates,
     deletions, acknowledgements, and held rows with a reason (`locked`,
     `deleted-by-user`, `missing-row`, `duplicate-rows`, `mapping-conflict`,
     `split`, `account-unavailable`). A new row, bank change or removal in an
     account that is closed or deleted is held as `account-unavailable`
     (Actual closes accounts only at zero, so a write would change a closed
     balance). A removal is held as `duplicate-rows` when another live row
     carries its import ID, so no copy is left behind unreported.
   - Passes 1 and 2 run inside one `runMutator`, as Actual's own bank sync
     does; the acknowledgement is sent after it.
   - Pass 1 adds missing rows through Actual's `reconcileTransactions`, so a
     hand-entered row with the same amount near the date is merged rather than
     duplicated, and import rules run. `reimportDeleted` is off.
   - Pass 2 reads the rows again and writes bank-field updates and deletions
     through `batchUpdateTransactions`. A split parent's date and status are
     copied to its children; an amount change on a split is held. A bank row
     is never merged into one line of a split.
   - A removal whose acknowledged row this budget has not received yet is held
     as `missing-row`, not acknowledged, so the row is deleted once it arrives.
   - Removals stay in the plan after they are acknowledged, marked
     `removalAcknowledged`. For those, a live row that reached this budget
     since (a late sync from another device) is deleted without a second
     acknowledgement; a deleted or absent row needs nothing.
4. Acknowledges what it wrote: `POST /financial/acknowledge` with
   `{ transactions: [{ canonicalId, actualTransactionId }], removals: [id],
   openings: [{ financialAccountId, actualTransactionId }] }` (`openings` is
   optional and sent only when there is one),
   in batches of 1,000 (the server accepts up to 10,000 per request).
   The server refuses the whole acknowledgement if any entry would map a
   transaction, opening or budget row twice, acknowledges a removal of a
   transaction that is not removed, or an opening of an account not mapped in
   the budget.

Writes come before the acknowledgement, so an interruption at any point leaves
rows the next run finds by imported ID and only acknowledges: never a duplicate,
never a lost row. The handler reports a failed acknowledgement as
`financial-sync-incomplete`, and runs one sync at a time per device.

Ownership when the bank and the user disagree: the bank owns amount, date, and
pending status, and posting clears a row; otherwise `cleared` is the user's (a
cleared row that turns pending stays cleared). The user owns category, payee,
and notes, which are never compared or changed. A reconciled row is never changed or deleted, and a row the
user deleted is not brought back. A row the server has acknowledged but this
budget lacks is held, not re-added, so an unsynced second device cannot cause a
duplicate.

**Pending marker.** Budget transactions carry a `pending` boolean, separate from
`cleared`. It reuses the `transactions.pending` column that every budget has had
since migration `1582384163573` and that Actual never read or wrote, so no
migration is needed and older clients already have the column. It syncs between
devices like any other transaction field. The transaction list shows a pending
row with a clock in the status column.

**Interface.** Bank Sync appears on budget accounts that are mapped to a bank
account and covers them alongside Actual's own connectors: a single account, a
group, or all accounts. The summary says how many rows were added, matched,
updated, and removed; held rows, connections that could not be refreshed, and
errors stay on screen until dismissed. Totals with and without pending are
slice 5.

**The held list** (W2.3 slice 2, `plans/w2-3-held.md`; server side since
2026-12-12, M1). `financial-held-review` (`{accountId?}`) reads the
server's latest plan and the budget as it is, and returns
`{asOf, rows: HeldRow[]}` (`financial-sync/held.ts`, `readHeld`). It runs
the sync's own `decideSync` and `decideOpenings` and writes nothing, so it
lists what the sync would hold if it ran now: a row the sync adds is never
held at its second pass, and a test runs both on one budget and compares.
Each `HeldRow` is a change or new row (`transaction`), a removal or an
opening, with its reason, the budget account it is in (or would go to),
the budget row and its figures, and the bank's figures. Listed: `locked`,
`split`, `missing-row`, `duplicate-rows`, `mapping-conflict` and
`account-unavailable`. Not listed: `deleted-by-user` and `own-history`,
the user's own choices, and `not-imported`, known only once Actual's import
runs. A deleted row is shown as no row; a transaction whose only copy here
is deleted is held as `mapping-conflict`. Before deciding, it takes the
steps the sync takes first: a mirrored refund split whose inflow the bank
changes is taken back (`decideRefundUndos`, shared with `undoRefunds`), so
its change lands and it is not listed as `split`. A removal with no row
here takes its account from the plan: each deletion carries `account`, the
budget account its bank account is mapped to (since 2026-12-12; missing
from older servers). An unreadable plan is an error, never an empty list.

One step is not taken: the sync undoes transfers that no longer stand
(`undoTransfers`) before it decides which amounts land, and the list does
not. Undoing a transfer writes only `transfer_id`, `payee` and `category`,
and neither which amounts land nor whether a mirror holds its lines reads
them, so the list comes out the same; matching the order would need a dry
run of `undoTransfers`.

Review shows the list as "Held back by bank sync" (M2,
`components/review/HeldReviewSection.tsx`), after Refunds and repayments in
the review lane.
It reads the list when Review opens and after each sync, and says the time
and that it is what bank sync would leave alone as the bank last reported
it (with the date when it was not read today). Each row gives the reason in a sentence, what would end it, the
budget's figures beside the bank's, and "Show transaction" when there is
a row here. On a wide screen that opens the account filtered to the row's
date and amount, since Actual's filters have no condition on one row; on
a phone it opens the transaction. When that account hides reconciled
transactions, a reconciled (`locked`) row says so on a wide screen, since
the filtered account would not show it. A hold that waits for another
device's rows says it ends once this budget syncs: bank sync itself
writes nothing here. Nothing in the list writes. When the list cannot be
read, the lane says so with "Try again" below its "Needs you" title, so it
does not lead the lane, telling an unreachable server (`network-failure`),
an error the server answered with (in a plain sentence, without its code),
and a failure in this budget apart; it is hidden when nothing is held, for
a budget the server does not serve (`unauthorized`, `budget-not-synced`,
`no-server`), and when the server has no bank connections set up
(`financial-not-configured`).

Two links lead to it (M3). The bank sync warning counts the rows the list
would show, openings held for a listed reason included
(`shared/held.ts`, shared with the server), and its "Review" button opens
Review. Rows Actual's import left out (`not-imported`) get a warning of
their own, since the list cannot show them; the user's own choices get
none. An account's balance check, once it has a check, reads that
account's list and, when any row is held, says how many with "See why",
which opens Review. It reads again whenever the budget's rows change, so
unlocking or splitting a held row clears it, and says nothing when the list
cannot be read.

One account's list (`{accountId}`) is what that account's mapping holds:
each row counts against the budget account its bank account maps to, whose
balance it affects, even when the user moved the row elsewhere; the row
still names the account it is in. A removal takes `deletion.account`, or
the row's account when an older server sent none. A removal from an older
server with no row here belongs to no account: it is in the full list
only.

A transaction the source removes, brings back, and removes again is deleted
again: the server clears its removal acknowledgement whenever a later
observation of it is not a removal.

Known limits:

- A transaction the source brings back after the row was deleted is held as
  `deleted-by-user`.
- Two devices adding the same row at the same moment can both write it; the
  next sync holds it as `duplicate-rows`.
- Merging uses Actual's fuzzy match, which skips rows that already carry an
  import ID. Mapping an account whose start date overlaps rows imported by
  Actual's own bank sync or a file import duplicates those rows.
- A reconciled row of the same amount within seven days absorbs a new bank
  transaction (Actual's matcher, pre-existing); it is reported as held
  `not-imported` on every sync.
- When a source posts a pending transaction under a new ID with no link to the
  pending one, the pending row is deleted with the user's edits and the posted
  one added.
- Deleting a removed row that is a transfer also deletes its counterpart in the
  other account, as Actual does for any transfer. Likewise, a bank amount or
  date change to a transfer row is copied to its counterpart, even when that
  counterpart is reconciled.
- A budget restored from a backup that predates rows the server has
  acknowledged holds those transactions as `missing-row` on every sync; the
  held list (W2.3 slice 2) is where the user sees them.
- Duplicating a bank row copies its import ID, so the next sync holds that
  transaction as `duplicate-rows` until one copy is deleted. The copy is not
  pending.

## Equity entered by hand

Private-company stock has no bank connection, so it is entered by hand on the
Equity page (Accounts → Equity, `/accounts/equity`) and becomes a source like
any other ([L061](ARCHITECTURE_LEDGER.md)). `packages/sync-server/src/equity/`
holds it; `financial/` knows nothing of it.

- **Company:** a name and, when the owner has one, a price per share with
  where it comes from (409A value, preferred price, or their own estimate) and
  its date. Without a price the company's value is unknown, never zero.
- **Grant:** stock options (with a strike), RSUs, or shares owned; the grant
  date, the number of shares, and, if it vests, a start, a length in months, a
  cliff, and a period (every month, 3, 6 or 12 months). Shares vest in equal
  whole parts each period (`floor(shares × k / periods)`); the cliff's periods
  vest at once when it ends. A month that has no such day ends on its last.
- **Batch:** provider `manual-equity`, connection = the company's ID, one
  investment account named after the company. Each grant with vested shares
  is a position in a security of its own (`derivative` for options, `equity`
  otherwise, subtype `private company`) at the price per share, or the price
  less the strike for options, floored at zero. Unvested shares are not
  positions. The account's balance is the total vested value, or none without
  a price. A removed company sends no positions and a zero balance.
- **Version:** revision × 1,000,000 + the UTC day (days since 1970). Saving a
  company or grant raises the revision; a new day raises the version, so the
  next read after a vest day ingests again. The server refreshes when a
  profile's financial store is opened and skips a company already ingested at
  its version.
- **Documents:** up to 10 per grant, 10 MB each, PDF, PNG or JPEG by their
  first bytes. Sealed with the vault key; given back to the owner only.

Routes (`POST`, session and profile, no budget): `/equity/overview`,
`/companies/save`, `/companies/remove`, `/grants/save`, `/grants/remove`,
`/documents/add`, `/documents/get`, `/documents/remove`. Read-only keys open
none of them.

## Watchlists

Named lists of tickers a person follows, at `/portfolio/watchlists` (W5,
[L070](ARCHITECTURE_LEDGER.md)). `packages/sync-server/src/watchlists/` holds
them; neither `financial/` nor `market-data/` knows of them.

- **Owned by the profile,** like every investment record. Tables
  `watchlists` and `watchlist_items` (migration `1798800000000-watchlists`)
  are keyed by `profile_id` and go when the profile does. Every query names
  the profile.
- **Sealed.** A list's name and each item (ticker, kind, note, target) are
  sealed with the vault key (`PLAID_ENCRYPTION_KEY`, as alerts are), bound to
  the profile, the record's kind and its ID. What a person watches is theirs;
  the public prices in `market_*` still say nothing of who asked (L065). IDs
  and times are not sealed. Without the key the routes answer
  `503 watchlists-not-configured`.
- **Item:** a ticker once a list (adding it again finds it, unchanged), the
  kind market data gave (`stock`, `etf`, `mutual-fund` or unknown), a note of
  up to 2,000 characters, and an optional target: `below` or `above` a price,
  kept as exact minor units of US dollars (`financial/money.ts`
  `decimalToMoney`), at least cents and at most four places. The target is
  stored for price alerts later; nothing alerts on it yet.
- **Limits:** 20 lists, 200 tickers a list, a name of 60 characters.
- **Never stored with a list:** the price, the day change, the distance to the
  target and whether it is held. The app reads them on each visit: prices from
  market data's quotes (`POST /market-data/quote`, fifty a request), holdings
  from the portfolio read model, matched by ticker and kind (L034, as the
  security page does, L069). Market securities carry no FIGI, so a list
  cannot match by one.

Routes (`POST`, session and profile, no budget): `/watchlists/list`, `/save`
(a new list without `id`, or a new name), `/remove`, `/items/add`
(`watchlistId`, `symbol`, `assetType`), `/items/change` (`id`, `change`:
`note` and `target` `{direction, price}` as decimal text), `/items/remove`.
Removing what is already gone succeeds. A read-only key opens `/list` only
([ASSISTANT_ACCESS.md](ASSISTANT_ACCESS.md#what-a-key-opens)); `actual market
watchlist` reads it. Handlers: `watchlists-get`, `watchlist-save`,
`watchlist-remove`, `watchlist-item-add`, `watchlist-item-change`,
`watchlist-item-remove` (`loot-core/src/server/watchlists/app.ts`); types in
`loot-core/src/types/models/watchlist.ts`.

## Trade log

Orders a person places at their broker (Fidelity), logged by hand, at
`/portfolio/orders` (W5, [L071](ARCHITECTURE_LEDGER.md)). Big Money never
places an order. `packages/sync-server/src/trade-orders/` holds them;
`financial/` and `market-data/` do not know of them.

- **Owned by the profile,** like every investment record. Table
  `trade_orders` (migration `1798900000000-trade-orders`) is keyed by
  `profile_id` and goes when the profile does. Every query names the profile.
- **Sealed.** Everything the person entered (account, ticker, side, size,
  prices, time in force, status, when it was placed, the broker's order
  number, rationale, notes, the watchlist item) is one payload sealed with the
  vault key (`PLAID_ENCRYPTION_KEY`, as watchlists are), bound to the
  profile, the kind of record and its ID. The order's ID and the time it was
  logged are not sealed. Without the key the routes answer
  `503 trade-orders-not-configured`.
- **An order:** an investment account (a portfolio account's `accountId`,
  kept as given: the log does not read financial storage, and an account
  later unlinked shows as "No longer linked"); a ticker and its kind; a side
  (`buy`, `sell`, `sell-short`, `buy-to-cover`; no options); a size of
  shares (to six places) or a dollar amount (to the cent); an order type with
  exactly the prices it needs (`market`; `limit` and `stop` prices;
  `stop-limit` both; `trailing-stop` a trail in dollars or a percent under
  100), each exact minor units of US dollars through `financial/money.ts`, at
  least cents and at most four places; a time in force (`day`, `gtc`,
  `good-till` a date); a status; when it was placed; the broker's order
  number (letters, digits and dashes, at most 40); rationale and notes of up
  to 2,000 characters; and the watchlist item it was planned from.
- **Statuses:** `planned`, `placed`, `partially-filled`, `filled`,
  `cancelled`, `expired`, `rejected`. A person sets `planned`, `placed`,
  `cancelled` and `rejected`; the rest are for fills. A plan has no placed
  time; one marked placed without a time was placed then, and keeps that
  time on later saves. An order a fill reached keeps the status the fill
  gave it whatever a hand edit says.
- **Fills are not matched yet.** Each order keeps `fillActivityIds`, the
  investment activity that filled it, always empty until matching with
  Plaid's buys and sells is built (the next step).
- **"Likely expired" is worked out on each read, never stored**
  (`isLikelyExpired`): an order still `placed` or `partially-filled` past
  16:00 New York time on its last trading day. A day order placed before the
  close of a trading day is for that day, otherwise for the next trading
  day; a good-till order's last day is the date's trading day. Good till
  cancelled is never likely expired here. Early closes are not known.
- **Limit:** 5,000 orders a profile.

Routes (`POST`, session and profile, no budget): `/trade-orders/list` (the
one logged last first), `/save` (`order`, a `TradeOrderDraft` with prices as
decimal text; with `id` it changes one), `/remove`. Removing what is gone
succeeds. A read-only key opens `/list` only
([ASSISTANT_ACCESS.md](ASSISTANT_ACCESS.md#what-a-key-opens)); `actual market
orders [ticker]` reads it. Handlers: `trade-orders-get`, `trade-order-save`,
`trade-order-remove` (`loot-core/src/server/trade-orders/app.ts`); types in
`loot-core/src/types/models/trade-order.ts`.

## Budget setup

`budget/setup` (`packages/loot-core/src/server/budget/setup.ts`, W9.3, L064)
writes what a person confirmed in budget setup, as one undoable change. It
checks first and writes nothing, returning `{ error: 'changed' }`, when any
amount differs from the `was` the person saw or a category in the amounts or
the yearly costs is gone. Otherwise it writes:

- **The group outside the month.** Found by the ids in the synced pref
  `budget-outside-month-groups`, then by the name "Outside the month" (a
  second group of that name cannot be made). Made when neither exists, with
  the categories "One-offs" and "Moved to investments", each made when
  missing. Its id is added to the pref. Running setup again makes nothing new.
- **What was sorted.** The plan's choices are merged into the synced pref
  `budget-sorted-spending`; a later choice for a payment replaces the earlier.
- **Past payments, only with `moveExisting`** (D7, off unless the person ticks
  it): each payment chosen `oneOff` or `moved` gets the matching category. For
  a split only that part moves. Without it, nothing's category changes.
- **Yearly schedules.** One per `YearlyCost`, named "<payee> (yearly)": payee,
  the seen payment's account, the amount (approximate), a yearly date from
  `nextDate`, and a rule action setting the category. Skipped when a running
  schedule already has that payee and category.
- **The month's amounts**, as `budget/set-amounts` does.

The two prefs are written to the `preferences` table, which Undo cannot take a
new row out of. So the first time setup writes one, it first stores the
empty value (`[]`, `{}`) outside the undo stack, and Undo restores that. The
schedule's category goes on its rule in a second batch, because a batch's
writes are not readable until it ends; both are in the one undoable call.

### After setup

`budget/sort-payment` (`server/budget/sort-payment.ts`) writes the answer for
one new payment that Needs you asked about, as one undoable change. It writes
nothing and returns `{ error: 'changed' }` when the payment is gone or is no
longer in the category the person saw.

- `oneOff`, `moved`: the payment goes to "One-offs" or "Moved to investments",
  made with their group as above when missing. Nothing is added to
  `budget-sorted-spending`.
- `usual`: recorded in `budget-sorted-spending`; the payment stays.
- `yearly`: recorded there too, with a yearly schedule as setup makes it, a year
  after the payment.
- `dismissed`: its id goes in the synced pref `budget-dismissed-spending`; the
  payment stays unsorted.

`budget/remember-spending` records or forgets one payment's kind, for "Count
it" and "Leave it out" on the suggested budget. Both seed a missing pref first,
as setup does (`server/budget/outside-month.ts`).

## Verification and Remaining Milestones

Automated tests cover bank/card/Venmo/PayPal-shaped observations, exact replay,
raw revision retention, encryption and persistence, budget/source/account isolation,
pending/posting/removal ordering, atomic rollback, stale versions, currency and
precision failures, unique ledger mappings, and schema reversal/cascade.
These are synthetic fixtures, isolated from real user data.

`financial/gate.test.ts` is W2's gate on fixtures. It covers a bank and a
card through the Plaid store and adapter, Venmo through its mail source, and
PayPal-shaped observations through the generic ingest, over one month. On
the plan it checks:

- spending and income;
- each bank account's opening against its true starting balance;
- each wallet's rows against its true balance;
- pending to posted, and a dropped pending purchase;
- replay, and source order.

W2.1's internal model/storage contract is implemented. W2.2's first slice
(bank balances, opening rows, the balance check's figures) is in place, and
the account page shows the check and offers an adjustment (PR 2);
transfers between the user's own accounts are matched and
linked (see Transfers; the review list is still to come);
W2.2 remains responsible for cross-source payment
matching, card settlements beyond those transfers, wallet
funding, refunds/reimbursements, splits, evidence, and undo. W2.3 remains responsible
for import/backfill previews, reconciliation balances, source replacement, and
history discrepancy review. The client ledger coordinator (slice 4) is in place;
the full W2 acceptance gate remains open until those workflows are exercised end
to end.
