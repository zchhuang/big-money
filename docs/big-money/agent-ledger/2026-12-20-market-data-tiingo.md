# 2026-12-20 — Market data: Tiingo lookup and daily history (market-data-tiingo)

- **Workstream:** W5.8 (new milestone, ROADMAP W5), branch
  `claude/market-data-tiingo`, based on `ad3f661`.
- **Decision (owner):** Tiingo's free tier as the primary source, Alpha Vantage
  as a fallback for quotes and search only. Recorded as ledger L065.

## Changes

- `packages/sync-server/src/market-data/`: models, Tiingo and Alpha Vantage
  adapters (fetch only, key in Tiingo's header, provider text never kept),
  schema and migration `1798700000000-market-data` (`market_instruments`,
  `market_quotes`, `market_daily_bars`; public, not profile-scoped, no lookup
  log, prices as exact decimal text), repository, limits (token buckets per
  profile and provider, monthly ticker count, pause on 429), service (fallback,
  backfill once then incremental, full re-read after a split or dividend,
  quote cache 2 min in market hours, shared in-flight requests), router
  (`/market-data/settings|search|quote|history`), the nightly
  `market-data.refresh` job (01:30 New York, one schedule per profile with a
  Tiingo key, held securities matched by ticker and type), a fixture provider.
- Keys: `CONNECTOR_SECRETS.marketdata` (`tiingo_apiKey`,
  `alphavantage_apiKey`), sealed in `profile_secrets`.
- loot-core handlers `market-data-settings-get|set`, `market-data-search`,
  `market-data-quotes`, `market-data-history`; types in
  `types/models/market-data.ts`.
- Settings → General → Market data (`MarketData.tsx`), anchor `market-data`,
  app search entry.
- Logging: `market.request`, `market.refresh`, job type, `market` reason
  prefix; LOGS.md section.
- Docs: MARKET_DATA.md, L065, ROADMAP W5.8, sync-server module row, release
  note.

## Checks

- `yarn typecheck`, `yarn lint:fix`: see the PR's Testing section. The lint
  error in `bin/check-plaid-environment.test.mts` (`node:test` dependency) is on
  the base too.
- Sync-server tests for `src/market-data` (providers on invented responses,
  service on real SQLite, job, router on the account database),
  `read-key-access`, `secrets`, `profiles`, `logging`, `migrations`; loot-core
  `server/market-data`; desktop-client `MarketData.test.tsx`.
- `background-jobs.test.ts` has two backup tests that time out on this machine
  on the base as well.
- Settings field driven on the 5007 test server with a throwaway server key:
  a fixture key saved, shown as saved, removed. Screenshots in
  `docs/pr-evidence/market-data/`.

## Not done

- No live Tiingo or Alpha Vantage call (no key). `/iex/?tickers=` with several
  tickers is not on Tiingo's documentation page.
- Search screen, security page, watchlists and trade records are later PRs.
- Limits live in memory and reset at a restart, except the monthly ticker
  count, which is seeded from stored request times.
