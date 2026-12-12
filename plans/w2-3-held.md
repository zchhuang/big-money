---
slug: w2-3-held
status: approved
created: 2026-12-12
---

# W2.3 slice 2: the held list in Review

## Purpose

The bank sync holds a bank transaction back instead of writing or changing
it when that would undo something the user did: they reconciled the row,
split it, deleted it, or closed its account. Today the user learns only a
count, in a warning after each sync, with no list, no reason and no way to
find the rows. When this slice is done, Review has a section that lists each
held transaction, says why it is held and what the user can do about it,
and opens the row. The sync warning and the account's balance check lead
there.

## Requirements

- ROADMAP W2.3: "discrepancy review"; W2's gate: "balances reconcile or
  explain their differences".
- `plans/w2-3-history.md`, decision 3 (approved 2026-12-12): the held list
  lives "in Review, as a section beside Transfers and Refunds"; held rows
  are not shown on the account page, and "the balance check there can link
  to the section".
- Coordinator (2026-12-12): slice 2 after slice 1, in milestones, each PR
  with full checks and a fresh review before it merges.
- Standing rules: never change an amount the bank reported without the
  user; invented fixtures, demo data and Plaid Sandbox only.

## What exists today

Checked in the code on 2026-12-12:

- **Held rows are not kept.** `applyLedgerPlan`
  (`financial-sync/coordinator.ts`) returns `held` (and `openings.held`) in
  its result and stores nothing. The server re-sends every mapped row in
  each plan, and `decideSync` (`decide.ts`) and `decideOpenings`
  (`openings.ts`) are pure, so the held set is worked out afresh at every
  sync.
- **What the user sees:** `financialSyncNotifications`
  (`desktop-client/src/financial/syncNotifications.ts`) shows "{{count}}
  bank transactions were held back because they conflict with changes in
  your budget." No list, reason or link. Held openings are not shown.
- **Review:** `ReviewQueuePage` mounts `TransferReviewSection` and
  `RefundReviewSection` above the categorization queue. Both read the
  server's financial store and decide through handlers in
  `financial/app.ts`, then run the sync.
- **Balance check:** `BankBalanceCheck` on the account page offers only
  "Add an adjustment" and links nowhere.
- **Reasons and what resolves them** (`HeldReason`, `OpeningHeldReason`):
  - `locked`: the row is reconciled. Unreconciling it lets the next sync
    apply the bank's change.
  - `split`: the bank changed the amount of a row the user split. Editing
    the split to the new amount ends it.
  - `deleted-by-user`: the user deleted the row; it stays deleted.
  - `missing-row`, `duplicate-rows`: another device's row has not arrived,
    or two copies exist. Syncing the budget, or deleting a copy, ends it.
  - `mapping-conflict`: a copy holds the import ID of a row acknowledged
    elsewhere. No path in the UI today.
  - `account-unavailable`: the account is closed or deleted. Reopening it
    ends it.
  - `not-imported`: Actual's import did not write the row (applier only).
  - `own-history` (openings only): the account has rows of the user's own;
    by design, the balance check offers an adjustment instead.

## Decisions

Approved by the coordinator on 2026-12-12, as proposed; the user may
revisit any of them.

1. **Where the list comes from**
   Proposal: worked out when Review opens, the way slice 1's preview is: read
   the plan for every mapped account, read the budget rows, and run
   `decideSync` and `decideOpenings` without writing anything. It is always
   current: unreconciling a row takes it off the list at once, without a
   sync.
   Trade-off: one plan request each time Review opens, as Transfers and
   Refunds already make. `not-imported` is only known once Actual's import
   runs, so the list cannot show it. The sync warning gives it a warning
   of its own, apart from the held count (accepted by the coordinator at
   the M3 review).
   Rejected: keeping the last sync's list in a synced preference, which is
   stale until the next sync and would show rows the user already fixed.
   Coordinator's note: the section says plainly that it reflects the
   bank's latest plan as of when Review opened, and when the plan request
   fails or the server cannot be reached it says so, never an empty list.
2. **Which reasons are listed**
   Proposal: the conflicts the user can act on: `locked`, `split`,
   `missing-row`, `duplicate-rows`, `mapping-conflict` and
   `account-unavailable`, for transactions and openings. Not
   `deleted-by-user` and not `own-history`: both are the user's choice, and
   FINANCIAL_DATA already says they raise no warning. The sync warning's
   count leaves them out too, so the count matches the list.
   Trade-off: a deleted row the bank still reports is not listed. Rejected:
   listing it, which would ask the user every time about a choice they made.
   Coordinator's note: the release note says the warning's count changed,
   for example "The bank sync warning now counts only transactions it held
   back for a reason you can fix, and links to them."
3. **What the user can do from the list**
   Proposal: each row shows the budget's figure beside the bank's (amount,
   date, status), the reason in a sentence, what would end it, and "Show
   transaction", which opens the row in its account. Nothing in the list
   writes: unreconciling, editing a split or reopening an account stay
   where they are in Actual, and the list changes on its own once they are
   done.
   Trade-off: two steps instead of one. Rejected for now: "Apply the bank's
   change", which would undo a reconciliation from a list. It can come
   later, with undo.
4. **Links into the list**
   Proposal: the sync warning gets "Review" that opens the section, and the
   account's balance check says how many of its rows are held, with the
   same link, when any are.
   Trade-off: the balance check reads the list for one account. It uses the
   same handler, limited to that account.

## Design

- **Handler** `financial-held-review` in `financial/app.ts`, with
  `{accountId?}`: reads the plan as the sync does, reads the budget rows
  with `readBudgetRows`, and returns `HeldRow[]` from a pure
  `describeHeld(plan, rows, openAccounts)` in `financial-sync/held.ts`.
  Each `HeldRow` carries the reason, the budget row's ID, account and
  figures (null when there is no row), the bank's figures, and whether it
  is an opening. No writes; a stale plan or an offline server returns an
  error the section shows.
- **Section** `HeldReviewSection` in `components/review/`, mounted after
  Refunds, with `useHeldReview` and `heldMessages.ts` for the sentences.
  It follows DESIGN.md (`theme.*` tokens, Plex Mono figures). No Bullion:
  nothing in the list asks the user to act at once, and "Show transaction"
  is a normal button (changed in M2).
- **Links:** `financialSyncNotifications` adds a button to the held warning;
  `BankBalanceCheck` adds a line with the count for its account.

## Milestones

### 1. The list on the server side

- Change: `describeHeld` and the `financial-held-review` handler.
- Acceptance: for a budget with a row in each listed reason, it returns
  each with its figures and reason, and nothing for deleted rows,
  own-history or rows the sync would write; it writes nothing.
- Verification: `yarn workspace @actual-app/core exec vitest run
  src/server/financial-sync/held.test.ts src/server/financial` passes, and
  a test that compares `describeHeld` with `applyLedgerPlan`'s held list on
  the same budget agrees.

### 2. The section in Review

- Change: `HeldReviewSection`, its hook and messages, mounted in
  `ReviewQueuePage`.
- Acceptance: each listed reason reads as a sentence with what ends it;
  "Show transaction" opens the row; an empty list shows nothing; an error
  says the list could not be read.
- Verification: `HeldReviewSection.test.tsx` passes; screenshots at 1280
  and 375 on demo data with invented held rows, Normal and Late.

### 3. Links in, and acceptance

- Change: the sync warning's button, the balance check's line, docs and a
  release note.
- Acceptance: after a sync with held rows, the warning opens the section;
  the account's balance check names its held count; on Plaid Sandbox, a
  reconciled row the bank changes is listed and leaves the list once it
  is unreconciled and synced.
- Verification: the UI tests for both links; the Sandbox run recorded in
  ROADMAP.

## Out of scope

- Writing anything from the list (decision 3).
- `not-imported` in the list (decision 1).
- Source replacement (slice 4), reprocessing and balance history (slice 5).

## Risks

- **The list and the sync disagree.** Both call the same pure functions on
  the same rows; milestone 1 has a test that runs both on one budget.
- **Review gets slow** with many mapped accounts. The plan is one request,
  as the sync makes; the rows are read in chunks, as `readBudgetRows` does.

## Progress

- [x] Decisions approved (coordinator, 2026-12-12)
- [x] M1 server list (2026-12-12)
- [x] M2 Review section (2026-12-12)
- [x] M3 links and acceptance (2026-12-12; Sandbox run in ROADMAP)

## Surprises

- M3: the old warning counted every held row, `not-imported` included, and
  said "1 bank transactions". It now counts what the list shows, openings
  held for a listed reason included, with a singular form. Rows Actual's
  import left out get their own warning, since the list cannot show them
  and dropping them would hide them; the coordinator may prefer otherwise.
  The list's reasons moved to `shared/held.ts` so the client counts the
  same set the server lists. The coordinator accepted the separate warning
  at review.
- M3 review: the balance-check line went stale when the held row was
  unlocked, reconciled or split on the account page, since none of those
  moves the balance. It now reads again on every change to the budget's
  rows.
- M3 review: one account's list followed where each row is. A row the user
  moved now counts against the account its bank account maps to, whose
  balance it affects; the list still names where it is. A removal from an
  older server, with no account and no row here, is in no account's list.
- M3: the balance check reads the account's list only once it has a check,
  so an account with no mapped bank account never asks, and it reads again
  whenever the check's figures change. When the list cannot be read it says
  nothing; Review says why.
- M3 on Sandbox: Plaid's custom user cannot change a transaction, so the
  run used `user_transactions_dynamic`, whose `/transactions/refresh` posts
  the pending ones: a reconciled pending row the bank posts is the change.

- M1: when the only copy of a row another device wrote is deleted here, the
  sync holds it as `mapping-conflict`, not `missing-row` (`findByImportedId`
  returns the deleted copy). The list keeps the sync's reason and shows no
  row for it, since a deleted row cannot be opened.
- M1 review: the list decides which amounts land without undoing transfers
  first, as the sync does. Known and harmless: undoing a transfer writes
  only `transfer_id`, `payee` and `category`, which neither that decision
  nor a mirror's lines read (FINANCIAL_DATA, the held list).
- M1 review: splitting `undoRefunds` into a decide step and its writes
  first restored one inflow twice when two records held the same lines on
  it. The decide step now treats a later record of lines on an inflow it
  restores as no longer holding, as the in-place restores did; a test with
  two records on one inflow passes on the old code and fails without the
  rule.
- M2: Actual's account filters have no condition on one row, so "Show
  transaction" on a wide screen opens the account filtered to the row's
  date and amount (a row of the same day and amount shows too). On a
  phone it opens the transaction itself. With "Hide reconciled" on, a
  reconciled row does not show in the filtered account.
