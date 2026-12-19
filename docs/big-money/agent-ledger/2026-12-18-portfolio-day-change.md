# 2026-12-18 — Portfolio day change known more often, and says why (claude/focused-chatelet-079284)

W5.1 (Portfolio), from the owner's report that most holdings showed an unknown
day change.

## Why

`portfolio/day-change.ts` compared a price only with a close kept for exactly
the trading day before. Plaid sends only the latest close, and the owner's
server started keeping closes when #197 began reading holdings on each refresh
(the server log shows the first investment reads on 2026-12-18, every six
hours since). So on the first day nothing had a close to compare with, and
after any day the server missed, a holding stayed unknown until two
consecutive closes were read. A price sent without a date that differed from
the latest close also had no day. The screens said only "unknown until their
prices and activity are read". Weekends, holidays and the type and scale of
prices were checked and are not a cause. The refresh schedule (every six
hours) already reads at least once between a close and the next open, so no
new job was added.

## Changes

- `day-change.ts`: the earlier price is the latest kept close from a trading
  day before the price's; `PortfolioDayChange.sessions` says how many trading
  days it covers. `dayChangeOf` returns the reason when unknown
  (`PortfolioDayChangeGap`: first-close, no-price, no-price-date, split,
  activity, shares), sent as `dayChangeGap` on each holding.
- An undated US dollar price that differs from the latest close is dated the
  next trading day when the read that first saw it came before a second
  session had opened (`trading-days.ts` `sessionOpenedBy`).
- `holding.ts` `holdingCloses`: a holding's page gets its last thirty closes.
- App: the Portfolio's day total counts one-day changes only; a change from an
  older close shows on its row "since" its day. Rows say why a change is
  unknown ("new today", "no price since Dec 9", …). "Biggest moves first"
  sorts by the size of the day's move (phone: the sort list). The holding page
  says what its day change compares and lists its price history
  (`PriceHistory.tsx`).
- FINANCIAL_DATA.md (Daily closing prices, Day change, the Portfolio page),
  release note `portfolio-day-change.md`.

## Checks

See the PR's Testing section for the commands and results. The new
`holdings.test.ts` cases (gap of several days, holiday, crypto, stale close,
new holding, undated price, reasons) fail on main.

## Open

- No market-data service was added. Plaid alone cannot give the close before
  a security's first read; a quote API could fill that first day, but needs
  the owner's decision (a key, and sending tickers to a third party).
- Only the US market calendar is known; other currencies count every weekday.
