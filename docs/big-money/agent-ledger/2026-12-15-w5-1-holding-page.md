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
