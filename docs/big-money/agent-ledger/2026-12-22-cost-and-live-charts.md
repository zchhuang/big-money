# 2026-12-22 — Cost with extra decimals, and a holding's charts from market data (claude/cost-and-live-charts)

- **Workstream:** W5.3 (cost basis) and W5.8 (market data). Branch
  `claude/cost-and-live-charts`, from main `e5b136c`.

## Changes

- **Cost basis read as unknown.** `plaid/normalize.ts` kept a computed Plaid
  figure (`institution_value`, `cost_basis`, a lot's `cost_basis`) at its own
  scale (`4417.3245` stored at scale 4) and dropped one with float noise
  (`1104.3200000000002`) as null. Every reader compares the scale with the
  account's, so both read as an unknown average, total cost and gain, and a
  non-null broker cost also stopped the derived cost from running. These
  figures are now rounded to the cent, half away from zero, from the printed
  decimal (`minorUnitMoney`, shared with activity rounding). Activity amounts
  keep their digits. The next refresh writes a new snapshot (its digest
  changes); no migration. L068.
- **Holding detail** carries `activityCoverage` (each account's activity read
  span, from its connection), so the client knows from when trades are
  complete.
- **Price chart** (`PriceChart.tsx`, `marketPrices.ts`): market-data history
  for the holding's ticker and kind (L034), 1M to Max, price or total return,
  change and percent from the history summary, hover with day and price, buys
  and sales as triangles, average cost as a dashed level (hidden in privacy
  mode). Falls back to the closes kept (`KeptClosesChart.tsx`, the old chart)
  without a key, for an unknown ticker, a ticker stored as another kind, or an
  outage, and says which.
- **Value over time** (`marketValue.ts`, pure): shares worked back from today's
  through the trades, times each day's close, from the latest start of the
  accounts' activity; the reads are kept, with the reason, for a short, no or
  late activity, a refused record, or trades that explain more shares than
  held. A split the closes show and no record explains starts the line after
  it. Leading days with no shares are left out.
- **Ranges** 1M, 3M, 6M, YTD, 1Y, 5Y, All on every portfolio chart
  (`PORTFOLIO_RANGES`, `portfolioRangeStart`). The portfolio page's value is
  still only the days read.
- **Demo market data:** `MARKET_DATA_FIXTURE=1` on development and e2e servers
  (`start:test-server`, `e2e/server/start-server.mjs` with the financial store)
  answers for Tiingo with the demo's invented prices from 2019
  (`market-data/demo.ts`, imported on first use).
- Docs: FINANCIAL_DATA (rounding rule), MARKET_DATA (screens), ROADMAP W5.8
  status, ARCHITECTURE_LEDGER L068, release note.

## Checks

- `yarn workspace @actual-app/sync-server vitest run src/financial src/plaid
  src/market-data`: 57 files, 1058 tests passed. The new cost tests failed
  before the fix (cost stored at scale 4 and the gain null; noise dropped to
  null).
- `yarn workspace @actual-app/web vitest run src/components/portfolio
  src/components/wealth`: 12 files, 174 passed. The listing-mismatch test was
  seen failing with the L034 check removed.
- `yarn typecheck` clean; `yarn lint:fix` clean except the existing
  `bin/check-plaid-environment.test.mts` error.
- Portfolio VRTs regenerated in the Playwright 1.61.1 docker image against
  fresh e2e servers (ports 5106 and 5306), then rerun without updating:
  11 passed. Every changed holding PNG was looked at.

## Left out

- The portfolio page's value is not worked back from the trades (a history
  request per holding per visit).
- No request to Tiingo with a real key was made here; the owner's server was
  not touched.
- A sold holding has no type left, so its price chart keeps the closes read.
