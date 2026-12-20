# 2026-12-20 — Cost from trades where the broker sends none (claude/derived-cost-basis)

- **Workstream:** W5.3, first slice (lots and basis). Branch
  `claude/derived-cost-basis`, on main `e8ddf2d`. Decision: L067.
- **Why:** the owner's brokerage holdings often come through Plaid with no
  cost basis, so total cost and unrealized gain read unknown. He asked for
  cost worked out from the data Big Money already reads, not a CSV import.

## Changes

- `sync-server/src/financial/portfolio/derived-basis.ts` (new, pure): replays
  a holding's stored activity into FIFO lots (buys with fees, reinvested
  dividends, sales and transfers out oldest first, splits spread over lots,
  transfers in without cost). Trusted only when the records explain every
  share exactly and activity was read through the snapshot with none refused;
  shares they do not explain are an opening lot with no cost (`partial`), and
  anything else is `unknown` with a reason. The broker's cost, or its tax
  lots' covering every share, always wins.
- Read models: `PortfolioHolding.basis` (`broker`, `derived`, `partial`,
  `unknown` + gap), `derivedBasis` and `partialBasis` on account summaries
  and totals, `PortfolioLot.isDerived`. A whole derived cost fills
  `costBasis`, so the gain, totals and the holding page's cost by day use it;
  a partial one leaves `costBasis` null. Worked out on every read: no new
  storage, no migration.
- App: `CostAmount` marks a calculated cost "calc." (tooltip and label
  "calculated from your trades"), shows "3,744.00 for 60 of 210 shares" for a
  partial one, and gives the reason for an unknown one (`basisText.ts`); the
  holding page says it in the Total cost context and lists derived lots; the
  portfolio summary counts "N costs from your trades". The assistant's
  investments answer says how many costs were calculated.
- Demo brokerage: BRKW now has no broker cost (derived in full) and NWIX has
  two lots, one bought before the activity window (partial).
- Plaid: no change. "Load history" (`plaid.activity-backfill`) already reads
  back to today − 730 days, Plaid's limit; the daily refresh reads the last
  month until it is run.
- Docs: FINANCIAL_DATA.md (Cost from trades), ROADMAP W5.3 status, L067,
  release note `derived-cost-basis.md`.

## Checks

- Vitest, sync-server `src/financial`, `src/plaid/portfolio-source.test.ts`,
  `src/read-keys`: 37 files, 702 tests pass (new `derived-basis.test.ts`,
  `holdings.test.ts` "cost from trades", demo and overview updates).
- Vitest, loot-core `server/ask.test.ts` and `server/financial`: 386 pass.
- Vitest, desktop-client `components/portfolio`: 109 pass (new cases in
  `PortfolioPage.test.tsx` and `HoldingPage.test.tsx` for the three states).
- `yarn typecheck` clean; `yarn lint:fix` clean except the existing
  `bin/check-plaid-environment.test.mts` error on main.
- VRT in the Playwright 1.61.1 docker image against fresh e2e servers (app
  and financial, HTTPS on 127.0.0.1): portfolio and portfolio.mobile updated
  (`--update-snapshots=changed`), then 10 of 10 pass without updating. The
  e2e test now opens BRKW (calculated) and NWIX (partial).
- Not run against a real Plaid Item or the owner's server.

## Left

- Realized gain, terms, income and fees by year, corporate actions as review
  items, user-entered basis (rest of W5.3).
- Positions bought more than 24 months before the history load, or moved in
  from another broker, stay unknown for those shares.
- Fractional quantities a broker rounds differently from its records read
  `shares` (exact comparison by design).
