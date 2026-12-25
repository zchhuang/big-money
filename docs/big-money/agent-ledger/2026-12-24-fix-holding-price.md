# 2026-12-24 — A holding's price is the newest close; 1D and 5D leave the cost out (claude/fix-holding-price)

- Workstream: W5.1 (holdings read model) and W5.8 (price chart) fixes, seen
  live on 1.12.0. Branch `claude/fix-holding-price`, from main `00bfbcb`.
- **Price (L072).** A holding page showed a price dated a day whose kept close
  on the same page was another figure, and worked its value and day change out
  from it. The broker had sent an older price under the newer date
  (`priceAsOf`); the header shows `pricedOn`, which came from that date, and
  the table lists the closes the source sent per day. `atNewestPrice` in
  `portfolio/day-change.ts` puts each latest position at a kept close from its
  price's trading day or later, in `portfolioInputs` (`financial/service.ts`),
  so every read model agrees. Value breaks and the broker-total check use the
  broker's own price (`ValuedPosition.brokerPrice`,
  `SnapshotValuation.brokerTotal`). Undated prices keep the existing rule.
- **Chart.** `PriceChart.tsx` passes no average cost to the 1D and 5D chart,
  so its scale is the day's prices. `IntradayPrices.tsx` was not edited; its
  `averageCost` prop is now always null and can be removed there.
- Checks: see the PR's Testing section. New tests in
  `portfolio/holdings.test.ts`, `portfolio/overview.test.ts` and
  `HoldingPage.test.tsx` failed before the fix and pass after.
- Not done: the value history keeps each read's prices, so its last point can
  differ from the page's value until the broker's next read. The root cause is
  inferred from the figures the owner reported; the owner's stored data was
  not read.
