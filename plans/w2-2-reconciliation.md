# W2.2 first slice: balances that match the bank, transfers counted once

Status: approved 2026-12-11. The user chose the recommended option for D1–D4;
D5 was not asked, so the recommended 5 days stands until the user says otherwise.
Workstream: W2.2 (ROADMAP), building on L010–L012 and the ledger coordinator
in FINANCIAL_DATA.md. Does not touch `financial/portfolio/` (W1.2).

## 1. Where things stand

- The financial model stores no bank balance. Plaid's stored account records
  carry `balances.current`, but `plaid/source.ts` reads only the currency.
- A budget account created from the mapping screen starts at 0, so its balance
  is the sum of the rows imported from the start date, not the bank's.
- A transfer between two mapped accounts arrives as two unlinked rows (an
  outflow and an inflow). Spending and income reports count both.
- Actual can already turn two existing rows into a transfer: the "Make
  transfer" batch action sets each row's payee to the other account's transfer
  payee and `transfer_id` to the other row (`useTransactionBatchActions`,
  `validForTransfer` in `shared/transfer`).

## 2. Bank balance in the model

- `SourceBatch.accounts[]` gains an optional `balance: { current: Money;
  asOf: string }`. Sign follows the transaction rule: an asset is positive, a
  debt negative (Plaid's credit and loan `current` is the amount owed, so the
  adapter negates it). A source that knows no balance omits it.
- The Plaid adapter reads `balances.current` with the account's precision.
  `null` (some institutions) means no balance.
- New table `financial_account_balances(profile_id, account_id, provider,
  connection_id, version, observed_at, payload)`: the latest balance each
  source reported for each account, sealed like other payloads. A stale
  version never replaces a newer one. History is not kept in this slice.

## 3. Starting balance (opening row)

For each financial account mapped in a budget, the plan carries an
**opening** entry:

    opening = bank current balance
              − sum of the posted, verified rows this mapping imports
                (dated on or after the start date, not removed)

- Pending rows are left out on both sides: Plaid's `current` is the posted
  balance for most depository accounts. Where an institution includes
  pending, the difference is the pending total and shows in the balance check.
- **Date:** the import start date, or, for "all history", the earliest
  imported transaction's date (the balance date if there is none), so the
  opening row is never after an imported row.
- **Row:** one per financial account per budget, import ID
  `big-money:opening:<financial account id>`, payee "Starting Balance" and,
  on budget, Actual's "Starting Balances" category (as `account-create` does).
  Two banks feeding one budget account give two opening rows that add up.
- **Ownership:** the opening row follows the same rules as bank rows (decision
  D1): the bank owns its amount and date, so it follows the computed value
  while the user has not reconciled it; the user owns payee, category and
  notes; a deleted opening row stays deleted; a reconciled one never changes.
  This absorbs Plaid's history arriving in the background after Link (only
  ~30 days are there at first), and a later change of start date.
- **When the Actual account already has its own history** (rows not written
  by Big Money), no opening row is written: it would double the user's own
  starting balance. The balance check shows the difference instead (D2).
- No server state: the coordinator finds the opening row by its import ID,
  as it does for bank rows, and does not acknowledge it.

## 4. Balance check

- The plan carries, per Actual account in the budget, the sum of the bank
  balances of every financial account mapped to it, and the oldest `asOf`. An
  account with no balance from its source is reported as `balance-unknown`.
- The coordinator compares it with the budget account's balance without
  pending rows (bank rows plus anything the user entered) and returns, per
  account: bank balance, budget balance, difference, pending total, as-of.
- PR 1 returns this in the `financial-sync` result. PR 2 shows it on the
  account and in the Bank Sync summary ("Matches the bank" / "Differs by $X
  since <date>"), with the causes the coordinator already knows (held rows,
  rows deleted by the user, rows before the start date).

## 5. Transfers between the user's own accounts

**Detection** runs on the server after ingestion, per profile, as a pure
function over canonical transactions (`financial/transfers/`):

- A candidate pair: two verified, posted transactions in two different
  financial accounts of the profile, same currency, amounts exactly opposite,
  dates at most 5 days apart, neither removed. Pending transactions wait until
  they post.
- Evidence recorded with the pair: amount, date gap, description signals
  ("transfer", "xfer", "payment", the other account's name), the source's own
  category where it has one (Plaid `TRANSFER_IN/OUT`, credit-card payment;
  the adapter passes it as a hint), and **uniqueness**: whether either side has
  another candidate in the window.
- Two observations of one movement vs two payments: only opposite amounts in
  two of the user's own accounts can pair. Equal charges never pair. When
  either side has more than one candidate, nothing is linked automatically
  and the pair is proposed for review.
- Stored in `financial_transfer_matches` (profile, out/in transaction, status
  `proposed | linked | rejected`, how it was decided, sealed evidence). A
  transaction belongs to at most one live match. A rejected pair is never
  proposed again.

**Linking in a budget:** the plan lists a match when both transactions' accounts
are mapped in that budget to **different** Actual accounts. The coordinator
links the two rows the way "Make transfer" does (payee, `transfer_id`, category
cleared when both accounts are on budget or both off budget). It links only
rows that exist, are not reconciled and are not split, and, for automatic
links, only when the user has not set a category on either row (D3).

**Undo and manual correction:** rejecting a link (from the review list in PR 4,
or by the user unlinking it in Actual, which the next sync notices) sets the
match to `rejected`; the plan then lists it as an unlink, and the coordinator
clears `transfer_id` on both rows and puts back the payee from the bank
description, with no category. The user can also link a proposed pair or any
two rows by hand; a hand-made link is recorded as `linked` by the user.

**Two bank accounts feeding one budget account:** a transfer between them is
an outflow and an inflow in the same Actual account. They net to zero, so the
balance is right, but Actual cannot make a transfer within one account (D4).

## 6. Decisions (user, 2026-12-11: D1a, D2a, D3a, D4a; D5 default)

- **D1. Opening row: follow or freeze?** (a, recommended) It follows the
  computed value until the account is reconciled, like other bank rows, so
  history that arrives later and start-date changes fix themselves. (b) It is
  written once and never changed; later differences show in the balance
  check, where the user adjusts by hand.
- **D2. Mapping into an account that already has its own rows.** (a,
  recommended) No opening row; the balance check shows the difference, and PR 2
  offers "Add an adjustment". (b) Write the opening row anyway.
- **D3. Transfers: link automatically?** (a, recommended) Link automatically
  only a unique pair with a transfer signal (source category or description)
  whose rows are still uncategorized; propose everything else for review.
  (b) Never link automatically: every pair waits for review. (c) Link every
  unique pair.
- **D4. Transfer between two accounts in the same budget account.** (a,
  recommended) Keep both rows, record the match, and let the review list
  categorize them together (or delete both) in one step. (b) Leave both out
  of the budget (excluded as `internal-transfer`), which keeps the account
  clean but hides real bank activity, and shows a temporary difference while
  only one side has arrived.
- **D5. Date window for a transfer pair.** 5 calendar days (recommended,
  covers ACH) or another number.

## 7. Pull requests

1. **Bank balances and opening rows** (this session, built 2026-12-11 on
   `claude/w2-2-balances`): balance in the source
   contract, Plaid adapter and storage; `openings` and `balances` in the
   ledger plan; the coordinator writes and follows opening rows and returns
   the balance check in the sync result; the mapping screen's copy stops
   saying a new account differs until reconciliation is added. Tests with
   fixtures only, failing first.
2. **Balance check on screen** and "Add an adjustment" (D2). The screen must
   say that editing the Starting Balance by hand without reconciling is put
   back at the next sync (D1), and that reconciling while a posted
   transaction is still on its way freezes the opening with it.
3. **Transfer matching** on the server (`financial/transfers/`), plan
   `transfers`/`unlinks`, coordinator linking and unlinking.
4. **Review list** for proposed and linked transfers, with undo; D4.

Out of scope: wallet funding, refunds, split purchases, reimbursements
(later W2.2 slices), balance history, and history-completeness tracking for
Plaid (W1).

## 8. Risks

- Plaid balances are cached and may be older than the transactions; the check
  shows the as-of date. Whether `current` includes pending varies by
  institution; Sandbox shows only Sandbox's behavior.
- A following opening row hides a transaction the bank never reported (D1a);
  reconciling the account freezes it, after which such a gap shows.

## 9. PR 4 design: transfers in the review queue (2026-12-12)

The review list is a **Transfers** section of the existing review queue
(`/review`, DESIGN.md section 5), above the categorization rows. It lists:

- **Proposed** pairs: Bullion prompt `? transfer`, Normal "Link", Bare "Not a
  transfer".
- **Held** links (an automatic link the budget could not make): the reason in
  Chalk Dim. A row with a category (`categorized`) offers "Link anyway"; every
  held row offers "Not a transfer". "Waiting for another device"
  (`link-on-its-way`) has no action.
- **One budget account** (D4): both rows sit in one budget account, so they
  cannot be a transfer. "Categorize both" (one category for both rows) and
  "Delete both"; each then marks the match decided by the user.
- **Linked automatically** in the last 30 days, each with a Bare "Unlink".

Decisions go to the server (`POST /transfers/decide`, with the revision):
`link` (proposed or linked → linked, by the user), `reject` (→ rejected, by
the user) and `restore` (back to the status and decider shown before the
user's decision, for Undo). A stale revision is refused. The app then applies
the plan at once (no bank refresh), so the budget changes with the click.
Undo works for decisions made on this visit, as in the categorization queue.
Hand-made links between two bank rows stay unrecorded (later).
