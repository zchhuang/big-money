# 2026-12-15 — Holding page (w5-1-holding-page)

- **Task:** fourth of five PRs for the Portfolio screens (W5.1), branch
  `claude/w5-1-holding-page`, on top of the account page (#126).
- **Changes:** `/financial/portfolio/holdings/:id` (`portfolio/holding.ts`,
  `portfolioHolding` in the financial service) and the handler
  `portfolio-holding-get`; the page `/portfolio/holdings/:holdingId`
  (`HoldingPage`, `CurrencyHolding` and its sections). Names in the holdings
  table and list link to it. `PortfolioSubpage`, `SummaryFigures` and `ChartKey`
  were taken out of the account page and the summary, to share.
- **Checks:** see the PR's Testing section.
- **Limits:** how long a lot was held runs to the day of its price, not to today.
  Two brokers' entries for one security join only when `matchHoldings` can
  match them. An account that stopped being read keeps its last value in the
  line.
- **After #124's review:** a holding ID can change, so the route finds a
  holding by any of its securities' IDs and an old link still works.
- **Screens review (same day):** dividends in different currencies are never
  added together. A cost shows even where the gain cannot be worked out (no
  price, or a short); a gain's percentage is of the cost it came from
  (`gainBase`), and a short's cost stays out of a total with long holdings. Each
  lot's value is its part of the position's, so the lots add up to it, also when
  only the broker's value is known. Lots and "Where you hold it" total the
  shares.
- **Recheck (same day):** the cost line leaves a gap on days whose cost is not
  known; only the line for money put in is joined (`isPutInJoined`). A
  split-sized price says so here too, and marks the value.
