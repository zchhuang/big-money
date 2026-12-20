# 2026-12-20 — Portfolio chart fixes and holding price chart (claude/portfolio-chart-fixes)

- **Workstream:** W5.1 (portfolio screens). Branch `claude/portfolio-chart-fixes`,
  from main at `ad3f661`.

## Changes

- **Unknown values were drawn as dips.** `valuePoints` (`valueSplit.ts`) now
  makes a day a gap (`isPartial`) when it has more unvalued holdings than the
  fewest in the range. The server still sums known values and counts
  `unknownValues`, as documented. The baseline is the fewest rather than zero
  so that a holding with no value on every day doesn't blank the whole chart.
  The tooltip and a note under the chart say when a day was left out.
- **Days were UTC.** `valueDays` and `day-change.ts` `isCountKnown` now date
  reads with `marketDate` (New York date, `trading-days.ts`). Tracking-account
  months follow, so an evening read on 31 December is December. A month row
  that moves out of the history is planned at 0, as for any restated history.
  FINANCIAL_DATA.md is updated.
- **ValueChart:** a known day with gaps on both sides is drawn as a dot. A chart
  with nothing known shows a note. Ticks fall on whole days, counted by date.
  `format` replaces `money`, and the dashed line is optional so that the
  price chart can reuse the chart.
- **HoldingHistory:** the key lists only the series that have data. Ranges
  count from today (`pointsInRange(points, range, today)`), with a note when
  the last read is more than five days old (also on ValueHistory).
- **PriceHistory:** a change over a skipped weekday says "since <day>"
  (`priceDays.ts` `hasWeekdayBetween`; holidays aren't known on the client).
  The table and the new `PriceChart` show whenever closes exist, also for a
  sold holding. `HOLDING_CLOSES` went from 30 to 400.

## Checks

- `yarn workspace @actual-app/sync-server run test src/financial`: 35 files,
  653 tests passed. The new valuation test fails on the base code.
- `yarn workspace @actual-app/web run test src/components/portfolio`: 105
  passed. The 7 new HoldingPage tests fail with the base components.
- `yarn typecheck` is clean. `yarn lint:fix` reports one error, in
  `bin/check-plaid-environment.test.mts`, which the base has too.
- UI: a local sync server on port 5017 and Vite on port 3021, with the demo
  investor (`/dev/demo?portfolio=1`) and headless Chrome. Before and after
  screenshots are in `docs/pr-evidence/portfolio-chart-fixes/`.

## Limits

- A market holiday between two closes still reads as "since <day>" on the
  client.
- The demo has no unvalued days, so the gap was exercised in unit and
  component tests only, not on screen.
