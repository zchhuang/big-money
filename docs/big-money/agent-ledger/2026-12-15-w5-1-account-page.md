# 2026-12-15 — Account page (w5-1-account-page)

- **Task:** third of five PRs for the Portfolio screens (W5.1), branch
  `claude/w5-1-account-page`, on top of the Portfolio page (#125).
- **Changes:** `/portfolio/accounts/:accountId` in `components/portfolio/`
  (`AccountPage`, `AccountContent` and its panels), reusing the Portfolio page's
  summary, chart and table. `portfolioAccount` also sends `activity` and
  `activityThrough` (`portfolio/activity.ts`). Fixed: a zero quantity or price
  written with decimals was stored as an empty string
  (`portfolio/numbers.ts`); Plaid's own parser never made one.
- **Checks:** see the PR's Testing section.
- **Limits:** activity shows the broker's own word when it is a rare kind. The
  demo's reads end on a fixed day, so its accounts always read as out of date.
- **Screens review (same day):** shares moved in or out carry their sign, which
  was dropped; "Buy" and "Sell" say it in words. A share of the portfolio that
  leaves out something with no value, or an account never read, is marked `*`
  and reads "of what has a value". Quantities are hidden in privacy mode.
