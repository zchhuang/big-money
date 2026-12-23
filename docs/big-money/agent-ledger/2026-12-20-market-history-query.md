# 2026-12-20 — Queryable market history, backfill of holdings (claude/market-history-query)

- **Workstream:** W5.8, market data. Branch `claude/market-history-query`, on
  main `0bd05f4` (after #221). Decision: L066.
- **Why:** the owner saved a Tiingo key and asked for the daily history to be
  easy to query, from the command line and from Claude.

## Changes

- `sync-server/src/market-data/query.ts` (new, pure): weekly and monthly bars,
  missing trading days, and figures (returns with and without dividends,
  yearly rate, largest fall, highest and lowest close) from stored daily bars.
- `POST /market-data/history` takes `from`, `to`, `interval`, `refresh` and
  answers with `missingDays`, `summary`, `historyStart`, `storedOnly`. With a
  read-only key, it and `/search` ask no provider: they are in
  `READ_KEY_ROUTES`, and search looks only at stored tickers. New refusal
  `market-data-not-stored`.
- `market-data.backfill` job: held securities with no history, 20 a run then
  an hour's pause, queued on key save, at start and by the nightly refresh,
  which now covers stored tickers only. `market.refresh` log has `kind`.
- loot-core: `market-data-history` takes a `MarketHistoryQuery`;
  `shared/ask/market.ts` adds `market_history` and `market_search`; questions
  can mark a parameter `required` (the MCP schema lists it).
- CLI: `actual market history` and `actual market search`
  (`src/commands/market.ts`).
- Docs: MARKET_DATA.md (Querying), ASSISTANT_ACCESS.md (Market prices),
  LOGS.md, ROADMAP W5.8, L065/L066, CLI README, AGENTS.md and the
  `ask-my-finances` skill; release note `market-history-query.md`.

## Checks

- Targeted Vitest: sync-server `src/market-data`, `read-key-access`,
  `src/logging`, `src/jobs`; loot-core `server/ask.test.ts`,
  `server/market-data`; the whole CLI package. All pass.
- `src/background-jobs.test.ts`: two backup tests time out here on this
  branch and on main alike (not touched by this change).
- End to end on a throwaway server (port 5007, data in /tmp): signed up,
  saved an invented Tiingo key (the backfill job ran, 0 holdings, no request),
  seeded invented bars, then `actual market history`, `market search`,
  `ask market-history` and `mcp` with a read key; and `market history` with a
  login, which found the ticker current and sent no request.
- No request to Tiingo with a real key; the backfill on real holdings is
  tested with the fixture provider only.

## Left

- The app has no screen for these queries yet (search screen, security page).
- A read key cannot fetch a ticker not stored; someone looks it up in the app
  or runs the command with a login.
