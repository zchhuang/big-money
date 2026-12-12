---
slug: w2-2-wallets
status: done
created: 2026-12-12
---

# W2.2 slice 3: money into and out of a wallet is counted once

## Purpose

A Venmo payment funded from a bank shows up twice: as a debit on the bank
statement and as a payment in the Venmo wallet. A cash-out shows up as a
wallet debit and a bank deposit. Unless each pair is recognized as money
moving between the user's own accounts, spending is counted twice, or the
wallet's balance drifts. When this slice is done, bank and card money that
funds a Venmo payment, and Venmo money cashed out to a bank, net out in the
budget, with fees counted once, and anything uncertain waits in review.

## Requirements

- ROADMAP W2.2: "reconcile … wallet funding/withdrawals … Record match
  evidence and support undo/manual correction. Cross-source matching must
  distinguish two observations of one payment from two independent
  payments."
- W2's gate: bank, card and Venmo fixtures replay "without duplicated
  spending" (PayPal has no source yet).
- Coordinator (2026-12-12): slice 3 is wallet funding and withdrawals, design
  first, decisions for the user before any code.
- Standing rules: never change an amount the bank reported; anything not
  certain is proposed, not linked; invented fixtures and Plaid Sandbox only.

## What exists today

Checked in the code on 2026-12-12, not yet run end to end:

- `venmoEmailSource` (`venmo/source.ts`, VENMO.md) already splits a receipt
  into legs:
  - a bank-funded payment is −X with a +X `:funding` leg (`transferHint`),
    so the wallet nets 0;
  - a cash-out is −(X − fee) with `transferHint`, plus a −fee `:fee` leg;
  - a card-funded payment's `:funding` leg is `unverified`
    (`card-funding-unverified`), because Venmo may add a card fee;
  - a payment that does not say how it was paid is a plain −X, `unverified`
    (`funding-unstated`).
- `detectTransfers` (`financial/transfers/detect.ts`) pairs an outflow with
  the exact opposite inflow in another account within
  `TRANSFER_WINDOW_DAYS` (5). It links without asking when the pair is
  unique and both sides say "transfer", or one side's description names the
  other account ("VENMO" names the "Venmo" wallet).
- The ledger plan leaves `unverified` rows out of the budget (FINANCIAL_DATA,
  "excluded").

So the plain cases probably already work, and the gaps are these:

1. **Plaid can veto the link.** `plaid/normalize.ts` sets
   `transferHint: false` for any category that is not a transfer, and
   `linksAlone` refuses a pair when either side says `false`. If Plaid files
   a Venmo debit under, say, general services, the pair is only proposed.
   How Plaid files Venmo rows is unverified.
2. **Card-funded payments count twice.** The card charge (X plus any fee)
   is spending; the wallet's −X payment is spending too; and the +X funding
   leg that would cancel it is `unverified`, so it never reaches the budget.
3. **Payments with no stated funding.** The −X payment is `unverified` and
   left out, so the bank's −X "VENMO" debit is the only trace: counted once,
   but as an uncategorized bank row with no person or note. A
   balance-funded payment of this kind is simply missing.
4. **Settlement delay.** A bank debit for Venmo funding can post several
   business days after the payment; over a weekend that can exceed 5
   calendar days.

## How it works (proposed)

- Milestone 1 proves the plain cases with fixture tests through the real
  ingestion path (a Plaid-shaped bank row and a Venmo receipt into one
  profile), and fixes gaps 1 and 4 if the tests show them.
- Gaps 2 and 3 get a **funding match**: a wallet payment whose funding is
  unverified or unstated, paired with a candidate debit in a bank or card
  account. It is always proposed; the user confirms it in the review queue.
  A confirmed funding match is the evidence that makes the wallet side
  usable: the budget then gets the payment, its funding leg and any fee, and
  the bank or card row is linked to the funding leg as a transfer.
- Card fees: the card charge is the truth for what the funding cost. A
  confirmed card funding match whose charge exceeds X records the difference
  as a fee in the wallet, so the card row and the funding leg are equal and
  opposite (a transfer), and the fee is spending once.

## Decisions

1. **Plaid's "not a transfer" on a wallet debit.**
   Decision (recommended): when one side is a wallet leg the source marked as
   a transfer (`transferHint: true`) and the other side's description names
   the wallet account, Plaid's `false` no longer blocks the link; the pair
   still has to be unique and exact. Everywhere else `false` keeps blocking.
   Trade-off: trusts the wallet's own receipt over Plaid's category for this
   one shape. Alternatives: (b) keep the veto and let these pairs be proposed
   (more review); (c) drop the veto everywhere (would reopen slice 1's
   friend-repayment risk).

2. **Window for wallet pairs.**
   Decision (recommended): 7 days when one side is a wallet leg, 5 elsewhere.
   Trade-off: a slightly wider net for wallets, still exact amounts and
   unique. Alternative: business days (needs a holiday calendar).

3. **Payments with unstated or card funding: how they enter the budget.**
   Decision (recommended): a funding match (above), proposed and confirmed
   by the user, stored on the server like a transfer match with its own
   status, revision and Undo. Until it is confirmed nothing changes, so
   nothing is counted twice.
   Trade-off: a review step for each such payment. Alternatives: (b) treat a
   same-amount "VENMO" bank debit within the window as proof and link
   without asking (fast, but two equal payments in a week would cross);
   (c) leave them out of the budget (today's behaviour: the bank row stands
   alone and the wallet balance drifts).

4. **Card fees.**
   Decision (recommended): when the user confirms a card funding match, the
   difference between the card charge and X becomes a fee row in the wallet,
   in a category the user picks once (default: none, so it goes to the
   category queue). Candidates: a card charge from X up to X + 3% + 1 cent,
   naming Venmo, within the window. Never more than X + 3% + 1 cent.
   Trade-off: one row the bank did not report in the wallet (the wallet is
   our own model, not a bank's ledger), instead of splitting the card's row.
   Alternatives: (b) split the card charge into a transfer part and a fee
   part (changes how the bank's row looks, and Actual's splits of
   imported rows are fragile); (c) treat the whole charge as the transfer
   and leave the wallet off by the fee.

5. **Two observations of one payment.**
   Decision (recommended): in this slice, "two observations" means the bank
   side and the wallet side of one movement, handled by the matches above.
   Two sources reporting the same wallet payment (Venmo mail plus a future
   Venmo CSV or PayPal API) is left until a second wallet source exists;
   the funding match's evidence records the source of each side so it can
   be extended.
   Trade-off: the general deduplication waits for W1.4 and W2.3.

6. **Top-ups ("Add money to Venmo").**
   Decision (recommended): out of this slice. The parser has no invented
   template for them; a real one is needed first (W1.3, user's mail).

## Milestones

### 1. The plain cases, end to end in fixtures

- Change: flow tests through the ingestion service with a Plaid-shaped bank
  account and `venmoEmailSource`: a bank-funded payment, a standard
  cash-out and an instant cash-out with a fee. Decisions 1 and 2 in
  `transfers/detect.ts` if the tests show the gaps.
- Acceptance: each pair is linked once, the wallet and the bank net to the
  movement, and the instant transfer's fee is the only spending.
- Verification: `yarn workspace @actual-app/sync-server exec vitest run
  src/financial` shows the new tests failing first, then passing.

### 2. Funding matches on the server

- Change: `financial/fundings/` (models, schema, repository, a pure
  `detect.ts`, service), run after transfers and before refunds. Candidates
  for unverified and unstated funding; card fee bounds (decision 4);
  decide, Undo and acknowledgement as for transfers. The ledger plan
  includes a confirmed match's wallet legs and its fee.
- Acceptance: a card-funded payment and an unstated one are proposed;
  confirming either puts the payment, funding and fee in the plan once;
  rejecting or undoing leaves today's behaviour; two equal payments are
  never linked to one debit.
- Verification: detection and service tests with the database, fail-first.

### 3. Applying it in the budget

- Change: `loot-core` applies a confirmed funding match: the wallet legs
  are written, and the bank or card row is linked to the funding leg as a
  transfer, with Undo.
- The same pass deletes every derived row (`big-money:funding:`, `:fee:`,
  `:payment:`) that `walletRows` no longer names, and updates the amount of
  one it still names (an amended charge changes the leg and the fee).
- Known limit: a match that is dissolved and proposed again gets a new ID,
  so its derived rows get new imported IDs. An unstated payment's derived
  row then loses the category the user gave it. Accepted for now.
- Acceptance: on a real test budget, the card charge plus the Venmo payment
  count as spending once (the payment's category), plus the fee.
- Verification: loot-core tests, and a test budget run.

### 4. The review queue

- Change: funding proposals in the Transfers section of Review, with the
  fee shown ("Card ending 1234 funds Venmo payment to NAME, fee 0.75"),
  Match, Not this, and Undo.
- Acceptance: screenshots at 1280 and 375 with invented data.
- Verification: component tests and the screenshots.

### 5. Acceptance on Plaid Sandbox and invented Venmo mail

- Change: none expected; ROADMAP evidence as in #62.
- Acceptance: a Sandbox checking and card with Venmo-shaped debits and a
  deposit, plus invented receipts for a bank-funded payment, a card-funded
  payment, an unstated one, and both cash-outs; spending counted once.
- Verification: the run and its screenshots.

## Out of scope

- PayPal (no source yet), top-ups (decision 6), and Venmo CSV statements.
- Deduplicating two sources' reports of the same wallet payment
  (decision 5).
- Splitting a Venmo payment shared with others (slice 2's repayments cover
  being paid back).

## Risks

- **Real descriptors and categories differ from Sandbox.** How Plaid names
  and categorizes Venmo debits, and how long they take to post, is
  unverified until the user's link. Decisions 1 and 2 are tuned on
  fixtures; the Sandbox run checks only the shapes we give it.
- **Fee rules are guesses.** VENMO.md's fee reading (instant transfers
  fee-inclusive, card fees about 3%) is unverified; real mail and the bank's
  rows will settle it. The 3% bound would refuse a larger real fee, leaving
  the pair to "Pays back…"-style manual linking.
- **A funding match and a transfer or refund on the same row.** The order
  (transfers, funding, refunds) and each module's `excluded` set keep a
  row in one match; tests cover a row that could be either.

## Progress

- [x] Decisions approved (2026-12-12, all six as recommended, by the coordinator for the user)
- [x] Milestone 1 (2026-12-12, fixture flow tests; decisions 1 and 2)
- [x] Milestone 2 (2026-12-12, server: funding matches and `walletRows`; L022)
- [x] Milestone 3 (2026-12-12, budget: `financial-sync/wallet-rows.ts`; loot-core tests on a test budget)
- [x] Milestone 4 (2026-12-12, the review queue lists proposed funding matches; two wallet-row fixes)
- [x] Milestone 5 (2026-12-12, Plaid Sandbox and invented Venmo mail; ROADMAP evidence)

## Surprises

- **A card-funded payment counts twice until milestone 2** (milestone 1).
  The card's charge (41.20) and the wallet's payment (40.00) are both
  outflows, and the funding leg is `unverified`, so it stays out. Making the
  leg verified was tried and reverted in review: it put an unlinked +40.00
  in the wallet, which To Budget would count as income, and only the net
  looked right. The leg stays unverified until milestone 2's funding match
  pairs it with the charge. A strict expected-failure test (`counts a
  card-funded Venmo payment once in categories`) holds the double count,
  and milestone 2 must turn it green.
- **A flat 7-day window breaks weekly series** (milestone 1, review). With
  equal Venmo payments a week apart, each debit had two candidates, so
  nothing was unique and automatic links fell back to proposals. Days 6–7
  now count only for a pair whose rows have no candidate within 5 days, and
  only when that wide pair is the only one for both rows.
- **How the budget writes the wallet side of a funding match** (milestone 2,
  coordinator, 2026-12-12). Actual links a transfer only between unsplit
  rows of equal amounts, so a card charge with a fee cannot link to the +X
  leg. A linked funding match makes **derived wallet rows**, owned by the
  match, never the source's rows: a funding leg `big-money:funding:<match>`
  (X + fee for a card, X for unstated funding) that the card or bank row
  links to, a fee row `big-money:fee:<match>` for −fee, and for unstated
  funding the −X payment. They live exactly as long as the link (unlink,
  rejection, Undo or a source row's removal deletes them), are found by
  imported ID, with no acknowledgement table, and re-ingesting the source never changes
  them. The source's unverified `:funding` leg is never written. Funding
  matches are a kind of transfer match, with the fee in their evidence.
