---
slug: w2-2-refunds
status: done
created: 2026-12-12
---

# W2.2 slice 2: refunds and reimbursements net out where the money was spent

## Purpose

A refund or a friend's repayment arrives as an inflow that the budget treats
as new money. It lands in "To Budget" or waits in the category queue, so
spending in the purchase's category looks too high and income looks too
high. This slice matches such an inflow to the purchase it pays back and
gives it the purchase's category, so that category's spending nets out. It
reuses slice 1's match → evidence → review → undo machinery
(`financial/transfers/`). When it is finished:

- a full refund at the same merchant is handled without asking;
- a partial refund or a repayment is one decision in the review queue;
- every match can be undone.

## Requirements

- ROADMAP W2.2: "reconcile … refunds … and reimbursements. Record match
  evidence and support undo/manual correction."
- Coordinator, 2026-12-12:
  - "Match a refund to its purchase (same merchant, opposite amount within a
    window), so it nets out in that category instead of counting as
    income."
  - "Same match / evidence / review / undo machinery as transfers."
- Slice 1 rules that carry over:
  - Nothing uncertain is applied without the user (D3a).
  - A decision the user undid is never made again.
  - A decision made on an old list is refused.
- Fixture and Sandbox data only in tests and evidence.

## How it works (proposed)

**A match** pairs one inflow with one earlier outflow of the same currency in
the user's own accounts. Its `kind` is `refund` or `reimbursement`, and it
carries evidence: amount and share of the purchase, day gap, signals, and
uniqueness. It has the same statuses and revision rules as a transfer match
(`proposed`, `linked`, `rejected`, `dissolved`).

**In the budget**, a linked match changes only the inflow's category. The
inflow takes the purchase's category. No rows are added, split or deleted,
and balances do not change. For a split purchase, a full refund mirrors the
split proportionally, with the same cent rounding as Actual's
**Distribute** for splits (`onDistributeRemainder` in
`TransactionsTable.tsx`): each line gets its share rounded down to the
cent, and the leftover cents go one at a time to the lines in their split
order. A partial refund of a split purchase is held for the user to pick a
category.

**Signals:**

- The same counterparty. This needs a new optional field, `counterparty`,
  on observations:
  - Plaid: `merchant_entity_id` when there is one, else the normalized
    `merchant_name`;
  - Venmo: the other party of a payment or refund, always a person (the
    mail can't tell a business from a person; settled in the M1 review).
- The source calls it a refund: Venmo's `refund` kind, or a description
  saying "refund" or "return" ("credit" dropped in review: interest and
  cashback credits use it).
- The amount is the full purchase amount or a part of it.

**Holds**, as with transfers:

- the purchase has no category yet: the match waits and is applied once the
  purchase is categorized;
- the user has already categorized the inflow: their category stays, and
  the match is shown as "categorized by you";
- either row is reconciled.

## Decisions

Approved as recommended by the user through the coordinator, 2026-12-12,
with two additions: reimbursement shares are capped at ½ to ⅙ (decision 4),
and the split mirror rounds like Actual's split Distribute (Milestone 3).

1. **What a match changes in the budget.**
   Decision (recommended): only the inflow's category, set to the
   purchase's, and it follows the purchase's category until the user edits
   the inflow by hand.
   Trade-off: the refund stays visible as its own row, so the account still
   matches the bank. Rejected:
   - editing the purchase into a split or a smaller amount: the row would no
     longer match the bank;
   - a transfer-style link: wrong, since the money isn't moving between the
     user's own accounts.

2. **When to link without asking.**
   Decision (recommended): only a **refund** that meets all of these:
   - same counterparty and same account;
   - exactly the full purchase amount;
   - one candidate purchase in the window;
   - a refund signal, or a Venmo `refund`.
     Partial refunds, cross-account refunds and every reimbursement are
     proposed.
     Trade-off: most refunds that are a bit unusual get a review step.
     Alternatives: (b) propose everything; (c) also link unique partial
     refunds at the same merchant.

3. **Window.**
   Decision (recommended): 90 days for refunds, since return windows run to
   about 90 days, and 60 days for reimbursements.
   Trade-off: wider windows give more candidates, so more proposals and
   fewer automatic links. Each is one constant beside
   `TRANSFER_WINDOW_DAYS`.

4. **Reimbursements: how they are found.**
   Decision (recommended): the server proposes only reimbursements with
   evidence:
   - a Venmo payment that settles a request the user sent, quoting the
     request's note;
   - or an inflow from a person (not a merchant) equal to the purchase or
     an even share of it, within 60 days. Shares are capped at ½ to ⅙
     (coordinator, 2026-12-12): an exact 1/n of the purchase for n from 2
     to 6, to the cent either way.
     Any inflow in the review queue also gets **"Pays back…"**. It opens the
     outflows in the window, ranked by amount fit and date, and the user picks
     one. That match is recorded as `user`.
     Trade-off: reimbursements without evidence need one manual pick. Rejected:
     proposing every inflow from a person, which would flood the queue with
     gifts and rent shares.

5. **Where matching lives.**
   Decision (recommended): on the server, in a new `financial/refunds/`
   module with its own `financial_refund_matches` and
   `financial_refund_applied` tables, mirroring `financial/transfers/`.
   - Pairing is the same for every budget. Categories belong to each
     budget, so the coordinator applies them.
   - "Pays back…" picks are recorded on the server through a new route.
     That also closes slice 1's gap for hand-made links, which were never
     recorded.
     Trade-off: a third pair of tables and a second decide/acknowledge route.
     Rejected: one generic "matches" table for transfers and refunds. It would
     mean migrating slice 1's tables for little gain now; ARCHITECTURE_LEDGER
     can revisit that once wallet funding adds a third kind.

6. **Counterparty on observations.**
   Decision (recommended): an optional `counterparty: {name, entityId?}` on
   `Observation`, filled by the Plaid and Venmo adapters. Rows already
   stored get it from the preserved `raw` by a replay at the next
   ingestion, with no migration of values.
   Trade-off: a contract change, recorded in ARCHITECTURE_LEDGER. Rejected:
   comparing descriptions, because "AMZN Mktp US*2K4" against
   "Amazon.com" fails or over-matches.

7. **A transaction in both a transfer and a refund candidate.**
   Decision (recommended): a live transfer match wins. Refund detection
   skips rows in a live transfer match, and a transfer proposal skips rows
   in a linked refund.
   Trade-off: a card refund that also looks like a payment needs one Unlink
   before it can be matched as a refund.

## Milestones

### 1. Counterparty on observations

- Change: `counterparty` in `financial/models.ts`, the Plaid adapter
  (`plaid/normalize.ts`) and the Venmo source (`venmo/source.ts`), stored
  with the transaction. FINANCIAL_DATA.md and an ARCHITECTURE_LEDGER entry.
- Acceptance: fixture transactions carry the counterparty, and replaying
  stored `raw` fills it for older rows.
- Verification: `yarn workspace @actual-app/sync-server vitest run src/plaid src/venmo src/financial`,
  with the new tests failing first.

### 2. Matching on the server

- Change: `financial/refunds/`
  - `detect.ts`: pure detection under decisions 2–4 and 7;
  - repository and schema;
  - service: decide, acknowledge and the "Pays back…" pick;
  - projection into the ledger plan (`refunds`, `refundReview`);
  - routes beside `/transfers`.
- Acceptance, in detection tests:
  - a full same-merchant refund is linked;
  - a partial refund is proposed;
  - two candidate purchases are proposed, never linked;
  - a rejected pair never returns;
  - a transfer row is never a refund candidate.
- Verification: `yarn workspace @actual-app/sync-server vitest run src/financial/refunds`.

### 3. Applying in the budget

- Change: `loot-core/src/server/financial-sync/refunds.ts`
  - set and follow the inflow's category;
  - the holds;
  - mirror a split purchase, rounding like split Distribute (see How it
    works);
  - report `applied`/`held`/`unlinked`;
  - undo restores the inflow's previous category.
- Acceptance, coordinator tests on a real test budget:
  - the category follows a recategorized purchase;
  - a hand-edited inflow is left alone;
  - a reconciled row is held;
  - Undo restores the previous category.
- Verification: `yarn workspace @actual-app/core vitest run src/server/financial-sync`.

### 4. Review

- Change: a **Refunds and repayments** section in the review queue, beside
  Transfers:
  - proposals with **Match** / **Not a refund**;
  - recent automatic matches with **Unmatch**;
  - held rows with their reason;
  - Undo.
  - **Pays back…** on any inflow in the category queue.
  - Desktop and phone, following DESIGN.md.
- Acceptance: component tests, plus screenshots on fixture data.
- Verification: `yarn workspace @actual-app/web vitest run src/components/review`.

### 5. Acceptance

- Change: a Plaid Sandbox run with a custom user that has a purchase and its
  refund, as in #51, plus Venmo fixtures for a request and its settlement.
  Evidence goes in ROADMAP.
- Acceptance: the refund nets out in the purchase's category on the budget
  screen, and the repayment is proposed and nets out once matched.
- Verification: the Sandbox run and its screenshots.

Each milestone is one PR, as in slice 1. Milestones 1 and 2 could be one PR
if they stay small.

## Out of scope

- Split purchases shared with others beyond a repayment match: a "split
  with" workflow and IOU tracking. Following up expected reimbursements
  belongs to W9.2.
- Wallet funding and withdrawals, and matching two sources' observations of
  one payment (slice 3, on top of W1.3's Venmo source).
- Changing the purchase row in any way.
- Refunds in another currency than the purchase.

## Risks

- **A refund matched to the wrong one of several purchases at the same
  merchant.** Only a unique candidate is linked without asking; anything
  else is proposed with its candidates. Tests cover two same-amount
  purchases.
- **Merchant identity varies between a purchase and its refund.** Some
  refunds carry no `merchant_entity_id` or a different name. Those are
  proposed, not linked. A refund with no counterparty at all is proposed
  only on its refund signal and a unique same-account purchase of its
  exact amount (coordinator, 2026-12-12; see Surprises). The Sandbox run checks one case, and real
  institutions remain unverified until the user's link.
- **Rent shares and gifts proposed as reimbursements.** Decision 4 needs
  evidence before proposing. A **Not a refund** rejects the pair for good.
- **Interaction with category suggestions (`actual categorize`).** A
  suggestion accepted on the inflow counts as the user's category (hold
  "categorized by you"). Coordinator tests cover the order.

## Progress

- [x] Decisions approved (2026-12-12)
- [x] Milestone 1 (2026-12-12, PR #54)
- [x] Milestone 2 (2026-12-12, server matching)
- [x] Milestone 3 (2026-12-12, applying in the budget)
- [x] Milestone 4 (2026-12-12, the review queue)
- [x] Milestone 5 (2026-12-12, Plaid Sandbox and invented Venmo mail; evidence in ROADMAP)

## Surprises

- **Venmo request-settled evidence is not read yet** (milestone 2). The
  Venmo parser does not keep payment requests, so decision 4's "request"
  evidence is not available. Reimbursements are proposed on a person
  counterparty and an exact share (1/1 to 1/6), never linked without asking.
  Reading requests is left for a later Venmo change.
- **Sticky links and capacity** (milestone 2 review). An applied automatic
  refund stays linked when a later inflow or another purchase appears, and
  user decisions can never take a purchase's linked total over its amount.
  A purchase revised down takes back the user's newest links first.
- **Held matches are not reported** (milestone 3). The plan named
  `applied`/`held`/`unlinked` reports; the server takes `applied` and
  `unapplied`, and a held match is simply listed again at the next sync.
  The sync result lists what is held, for the review list (milestone 4).
- **The split mirror is exact for full refunds.** A partial refund of a
  split purchase stays held as decided, so Distribute rounding only changes
  amounts once partial mirrors are allowed. `mirrorLines` is pinned to
  Distribute's results now, so that change needs no new rounding.
- **What "Pays back…" lists** (milestone 4). The budget lists the
  candidates from its own bank rows, so it cannot tell what is left of a
  purchase: one already paid back in full is listed, and the server
  refuses the pick with a clear message. A user's match the budget holds
  (for example the purchase has no category) is not in the review list, so
  the pick's message says why the category did not move.
- **Undo of a pick comes from the server** (milestone 4 review). Only the
  server knows which matches a pick changed and what they were, so the pick
  answers with the steps that take it back, and the budget applies them in
  order. A later step that no longer applies leaves that match as it is,
  and the message says so.
- **Sandbox merchants are uneven** (milestone 5). Plaid's custom Sandbox
  user enriched some rows with a merchant on a later read ("Sand Box" for
  two different shops) and left a purchase and its refund without one. With
  no counterparty, the refund is not proposed and waits for **Pays back…**,
  as designed. An automatic refund link is seen in fixtures only until the
  user's own institutions.
  **Follow-up (coordinator, 2026-12-12):** such a refund is now proposed,
  never linked, when it has `refundHint` and exactly one same-account
  purchase of its exact amount in the 90-day window. Without the refund
  signal it still waits for **Pays back…**.
