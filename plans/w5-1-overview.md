---
slug: w5-1-overview
status: approved
created: 2026-12-12
---

# W5.1 Overview: valuation, reconciliation, tracking rows and screens

## Purpose

W1.2 built the ingest half of W5.1: securities, a dated series of full
holdings snapshots per account, windowed activity, all in
`financial/portfolio/`. Nothing turns them into a figure the user sees.
When W5.1 is done, each investment account has a value with its as-of and
source, positions with basis and unrealized gain where the broker reports
them ("unknown" otherwise), a check against the broker's own total, an
off-budget tracking account in the budget whose balance equals that value,
and two screens: Portfolio overview and Account holdings.

## Requirements

Approved by the coordinator on 2026-12-12, with these conditions:

- State the rounding order (per holding, then summed) and keep a fixture
  where the two orders differ (M1).
- M2's valuation rows go through the held reasons and lists of #79, #80 and
  #82: a reconciled or locked row is held and listed, never overwritten;
  the balance check and the sync warning stay consistent.
- The Q8 caveat is visible to the user (the row's payee or notes, or the
  account view), not only in docs (M2).
- Outflow only where the state table says, never reading as negative money;
  no new colour (M3).
- The on-budget refusal has a clear message and a test, and leaves
  depository mappings alone (M2).

- ROADMAP W5.1 _Accepted when_: the fixture reconciles within $0.01 per
  holding; re-reading a snapshot writes nothing; the tracking account's
  balance equals the snapshot total; missing basis shows "unknown", not $0.
- W5 plan (approved 2026-12-08), section 7, W5.1 evidence list: ingestion,
  adapter, coordinator tests; screenshots in both modes, desktop and phone;
  a Plaid Sandbox investments Item end to end, recorded with no keys.
- W5 plan sections 3 (ledger relation, storage), 4 (precision, reconciliation)
  and 5 (screens, states).
- Q1–Q14 at their proposed defaults (coordinator, 2026-12-12).

## What exists today (checked 2026-12-12, main at c04312d11)

- `financial/portfolio/`: `Quantity`, `Price`, `SourcePosition` (side,
  quantity magnitude, price and its date, reported value, cost basis or
  `null`, tax lots), `HoldingSnapshot` (version/observedAt and
  confirmedVersion/confirmedAt). Snapshots are already kept as a series; an
  identical re-read only confirms the latest (`portfolio.test.ts`).
- Reads: `securities()`, `latestHoldings(id)`, `holdingHistory(id)`,
  `activity(id)`. No HTTP route.
- `financial_account_balances` already stores the broker's account total
  (Plaid `balances.current`) for investment accounts.
- Mapping to a **new** budget account already makes investment and loan
  accounts off budget (`loot-core/src/server/financial/app.ts`,
  `OFF_BUDGET_TYPES`). Mapping to an **existing** on-budget account is not
  refused.
- `projection.ts` plans nothing for investment accounts: no rows, no opening,
  and `balances` reports them `not-a-cash-account`.
- The coordinator applies `openings` with "follow until reconciled"
  ownership (L015), acknowledged by import ID.
- The Stat Strip (DESIGN.md section 5) is not built.

## Decisions this plan makes (defaults; say if any is wrong)

1. **Holding value** = quantity × institution price, exact at the summed
   scale, rounded once to cents, half away from zero; short positions are
   negative. With no price, the broker's reported value is used; with
   neither, the value is unknown and the account total is **partial** with a
   count. Totals are sums of the rounded rows shown.
2. **Unrealized gain** = value − cost basis for long positions with a basis;
   `null` basis is "unknown", never 0. Short positions show gain "unknown" in
   W5.1 (Plaid's basis sign for shorts is unclear; W5.3 owns lots).
3. **Reconciliation (W5.1 part):** the value check only, as the plan's
   section 4 table: per holding, |q × p − reported value| ≤ $0.01; per
   account, |Σ holding values − broker total| ≤ $0.01 × number of holdings.
   Quantity, cash and basis roll-forward checks need activity and lots
   (W5.2, W5.3). Missing broker total: "not checked", not "reconciled".
4. **Value history:** one value per account per calendar day (UTC date of
   `observedAt`), from the last snapshot of that day, carried through
   `confirmedAt`. Across sources (a relink), the snapshot read most recently
   at that time wins, as `latestHoldings` already does.
5. **Tracking rows (Q8 default, monthly):** for a mapped investment
   account, the plan's existing `openings` carries a Starting Balance equal
   to the first snapshot's value, and a new optional `valuations` list
   carries one row per month, import ID
   `big-money:valuation:<account>:<YYYY-MM>`, amount = month's closing value
   − previous close (first month: − first snapshot value), dated on the
   month's closing snapshot, payee "Market value change". Zero months write
   no row. `balances` gets `bankBalance` = latest snapshot total, so the
   account page's balance check says "Matches the broker" (the existing
   W2.2 check, unchanged). Rows follow until reconciled, a deleted row is
   not brought back, as for openings (L015). Until W5.2, a contribution
   shows inside the month's valuation change; W5.2 adds flow rows and
   subtracts them.
6. **Investment accounts map only to off-budget budget accounts.** The app
   refuses an on-budget target (`investment-needs-off-budget`), because a
   market move must never be spending.
7. **Stale** = price as-of before the previous weekday, or the connection
   missed the account in its last refresh (`collections.missing`). Market
   holidays are not modelled (W8.1's calendar); a holiday Monday reads
   stale until Tuesday's read.
8. **Screens leave out** "income this year" (needs W5.2 activity) and the
   allocation summary (needs W5.5 asset classes and Q9 colours). The Stat
   Strip shows total value, unrealized gain (partial-aware) and cash.
9. **Navigation:** Portfolio is a menu item (desktop top bar; phone More
   page), route `/portfolio`, account route `/portfolio/:accountId`. The
   phone tab bar keeps its four tabs.

## Milestones (one PR each, from latest main)

### M1 — Valuation and reconciliation, read API (server + contract)

- `financial/portfolio/valuation.ts` (pure): holding value, gain, account
  valuation (total, cash line from `type cash`/`isCashEquivalent`, partial
  counts), daily value series from the snapshot history.
- `financial/portfolio/reconciliation.ts` (pure): the value check, with each
  break's difference.
- Shared read-model types in `loot-core/src/types/models/portfolio.ts`.
- Routes `/financial/portfolio/overview` and
  `/financial/portfolio/accounts/:id` with their loot-core handlers
  (`financial/app.ts`), owner-scoped like every financial route.
- An invented fixture brokerage (`portfolio/fixtures.ts`): a taxable account
  and an IRA; a money-market sweep; one option (share-equivalent quantity);
  one position with no basis; one position with no price; one account whose
  broker total is off by $0.05.
- Tests first: rounding at the half cent both signs; fixture reconciles
  within $0.01 per holding; the $0.05 account is unreconciled with the
  difference; no-basis gain is `null` not 0; no-price total is partial;
  re-reading the fixture writes nothing and the series does not grow; a
  changed price adds one day point; a second profile reads not found.
- Docs: FINANCIAL_DATA.md Portfolio (valuation, reconciliation, routes),
  ARCHITECTURE_LEDGER L013 status, AGENT_LEDGER, release note.

### M2 — Tracking account rows (plan + coordinator)

- `projection.ts`: investment `balances` from the latest valuation; the
  Starting Balance from the first snapshot; `valuations` in `LedgerPlan`
  (optional, so an older server's plan still applies).
- Migration: valuation-row acknowledgements per budget
  (`financial_valuation_rows`: file, account, month, Actual transaction).
- Coordinator `financial-sync/valuations.ts`, modelled on `openings.ts`:
  insert, follow, hold when reconciled or deleted, acknowledge.
- App: refuse mapping an investment account to an on-budget account.
- Tests first: projection over the fixture's two months gives opening +
  valuations = latest total; a reconciled valuation row is held; a
  deleted one is not rewritten; coordinator test that the budget account
  balance equals the snapshot total; the on-budget refusal.
- Evidence: a Sandbox run (local server, throwaway data folder): link
  `ins_109508` with Investments, map to a new account, Bank Sync, and the
  account's balance equals the overview total. Recorded without keys.

### M3 — Portfolio overview and Account holdings screens

- `components/portfolio/`: `PortfolioPage` (Stat Strip: value, unrealized
  gain, cash; accounts table with value, as-of and Source Health status),
  `AccountHoldingsPage` (holdings table: security, quantity, price and
  as-of, value, weight, basis, gain; cash and sweep lines; reconciliation
  line), phone layouts (security, value, gain).
- States: empty (one step to connect), fresh, stale (status in Outflow, last
  success), partial ("unknown" cells, total marked partial with a count),
  unreconciled (a line under the Stat Strip naming the break), error (last
  good figures, retry).
- Night Shift only: `theme.*` tokens, figures in IBM Plex Mono via
  `FinancialText`; Bullion only for the one action. Stat Strip built as a
  reusable component and DESIGN.md section 0 updated.
- Tests: component tests for each state, "unknown" not "$0.00"; an e2e
  test on the fixture data.
- Screenshots (headless Playwright, dev server with a throwaway data
  folder, fixture or Sandbox data only): both screens at 1280 and 375,
  Normal and Late; "before" is the base branch's `/portfolio` (not found)
  and Bank Sync. May split into M3a (overview) and M3b (holdings) if the
  diff passes ~1,500 lines.

Each PR: `yarn typecheck`, `yarn lint:fix`, the package tests,
`yarn test --no-cache`; release note; AGENT_LEDGER entry; roadmap
evidence under W5.1. Not merged by this session.

## Out of scope

Activity screens, flows into the ledger, CSV import, roll-forward checks
(W5.2); lots and realized gain (W5.3); returns (W5.4); allocation and
asset classes (W5.5); options detail (W5.6); a daily snapshot job (W8.1
registration; manual refresh and Bank Sync until then).

## Defaults I would question

- **Q10 (warning colour = Bullion):** the W5 plan's own state table puts
  stale in Outflow, and Bullion means "act here". I follow the state table:
  stale and unreconciled in Outflow, Bullion only on Reconnect/Review. No
  new colour is introduced, so nothing undecided is decided.
- **Q8 before W5.2:** monthly valuation rows absorb contributions until
  W5.2 lands flow rows; the account's balance is right, the row's label is
  not. Acceptable for one milestone gap; noted in the release note.

No question needs the owner before M1.
