# 2026-12-23 — Look up any ticker, a security page, and 1D and 5D price ranges (claude/stock-search-intraday)

- **Workstream:** W5.8 (market data and lookup). Branch
  `claude/stock-search-intraday`, from main `da733d0`.

## Changes

- **Intraday route** `POST /market-data/intraday` (`{symbol, range: 1d|5d}`),
  handler `market-data-intraday`, type `MarketIntraday`. The Tiingo adapter
  reads `/iex/<ticker>/prices?startDate=&resampleFreq=5min&afterHours=false`;
  a 403 there is `PLAN_REFUSED` (the key reads daily prices, so it is the
  plan), a 401 stays `KEY_REFUSED`, a 200 `detail` is `NO_INTRADAY`. One
  request over ten calendar days at five minutes serves both ranges
  (`intraday.ts`, pure: sessions, resampling to 30 minutes for 5D, the close
  before). Bars are kept in server memory only (5 minutes while trading, an
  hour after), a plan refusal stops asking for six hours, a mutual fund is
  never asked. Not open to read-only keys. L069.
- **Demo market data** (`market-data/demo.ts`): three tickers the demo does
  not hold (LMNG, HDVX, CGRX) for search, on their own seed so the held
  tickers' prices did not move, and five-minute bars of the last seven
  sessions of each stock and ETF, ending on each day's own close.
- **Client:** `SecuritySearch.tsx` on the portfolio page (and app search's
  last row, `?q=`), "Held" by ticker and kind (L034); `SecurityPage.tsx` at
  `/portfolio/securities/:ticker` (summary, "You hold this" with a link, the
  same `PriceChart`, a year's figures); `PriceChart` gains 1D and 5D
  (`IntradayPrices.tsx`) for stocks and ETFs, hidden for funds with a note;
  `ValueChart` takes an optional `axis` for sessions put end to end;
  `MarketGapNote.tsx` says why market data has nothing (key with a Settings
  link, limit, plan, no intraday, not found, unreachable).
- Docs: MARKET_DATA (search, security page, Intraday with the plan caveat),
  LOGS (`intraday` call, new codes), ROADMAP W5.8 status, ARCHITECTURE_LEDGER
  L069, DESIGN.md Portfolio, release note.

## Checks

- `vitest run src/market-data` (sync-server): 7 files, 59 tests passed.
  The plan-refusal memory test was seen failing with the check disabled.
- `vitest run src/server/market-data` (loot-core): 2 passed.
- `vitest run src/components/portfolio src/components/CommandBar.test.tsx
  src/components/wealth src/components/appSearch` (web): 18 files, 216 tests passed.
- `yarn typecheck` clean; `yarn lint:fix` clean except the existing
  `bin/check-plaid-environment.test.mts` error.
- Exercised on `yarn start:test-server` (5007, fixture market data) with
  Playwright in docker: search, LMNG's page, 1D, 5D, a fund without 1D, phone
  width.
- Portfolio VRTs regenerated in the Playwright 1.61.1 image against fresh e2e
  servers, then rerun without updating: 12 passed.

## Left out

- No request to Tiingo with a real key; whether the free plan answers IEX
  intraday is not known. The fallback is built for either answer.
- Watchlists; early-close days (a half day leaves room to 16:00).
