# 2026-12-24 — 1D on the portfolio's value chart (claude/portfolio-one-day)

- **Workstream:** W5.8 (market data). Branch `claude/portfolio-one-day`, from
  main `00bfbcb`.

## Changes

- **1D on the value chart** of the portfolio page and of each investment
  account (`DayValue.tsx`): the latest regular session in five-minute steps,
  with the change from the close before. The shares held now, times each
  stock's and ETF's price from `market-data-intraday`; cash, funds and anything
  else stay at their last value, and a note counts them. Not offered when
  nothing held is a stock or an ETF.
- **`intradayValue.ts`** (pure, exact): which tickers to ask for (at most 25,
  the largest first), how old their prices may be, and the line. With a close
  before missing the change is unknown, never a wrong figure. A ticker matches
  by its letters and kind (L034).
- **`maxAgeMinutes`** (5 to 60) on `POST /market-data/intraday`: a portfolio
  asks for one ticker each, so it takes older kept bars (two minutes per
  ticker) and stays near 30 of a Tiingo key's 50 requests an hour. Bars that do
  not reach today's session yet are still asked for after five minutes.
- `sessionAxis` moved out of `IntradayPrices.tsx` to its own file, unchanged.
- Docs: MARKET_DATA, DESIGN.md Portfolio, ARCHITECTURE_LEDGER L069, release note.

## Checks

- The pull request's Testing section has the commands and their results.

## Left out

- Real prices: whether the owner's Tiingo plan answers intraday is still not
  known; without it the chart says so and the longer ranges work.
- Trades made today: the line uses the shares held now all day, and says so.
- The line ends on market prices, so it can differ from the page's total,
  which is what the brokers last sent.
