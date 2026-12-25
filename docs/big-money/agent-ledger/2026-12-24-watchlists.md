# 2026-12-24 — Watchlists (claude/watchlists)

- **Workstream:** W5 (portfolio; prices from W5.8 market data). Branch
  `claude/watchlists`, from main `00bfbcb` (release 1.12.0).

## Changes

- **Server module `src/watchlists/`** (models, schema, migration
  `1798800000000-watchlists`, repository, service, router, index), mounted at
  `/watchlists`: `list`, `save`, `remove`, `items/add`, `items/change`,
  `items/remove`. Owned by the profile; names and items (ticker, kind, note,
  target) sealed with the vault key, bound to profile, kind and ID. A ticker
  is once a list (adding again returns it unchanged); removals of what is
  gone succeed. Target `below`/`above` as exact USD minor units through
  `financial/money.ts`. Limits 20 lists, 200 items, 60-character names,
  2,000-character notes. `server.error` gains `where: watchlists`.
- **Read-only keys** open `POST /watchlists/list` (`READ_KEY_ROUTES`, and
  `read-key-access.test.ts` knows the mount). `actual market watchlist [name]`
  prints one row a ticker. No MCP question: a note is personal text, and the
  ask layer has no privacy class for it yet.
- **loot-core** `server/watchlists/app.ts` handlers and
  `types/models/watchlist.ts`.
- **Client:** `WatchlistsPage.tsx` at `/portfolio/watchlists` (list tabs, new,
  rename, remove; add through the look-up field; sortable table on desktop,
  two-line list with a sort choice on a phone; inline editor for note and
  target). Price and day change from `market-data-quotes` (fifty a request),
  distance to target and "Held" (by ticker and kind, `holdingOf`) worked out
  on each read (`watchlistRows.ts`). `WatchlistStar.tsx` on the security page.
  The portfolio page links to Watchlists; app search finds it.
- Docs: FINANCIAL_DATA (Watchlists), ARCHITECTURE_LEDGER L070, MARKET_DATA,
  ASSISTANT_ACCESS, ROADMAP W5.8 status, DESIGN.md Portfolio, sync-server and
  CLI guides, release note.

## Checks

- sync-server `vitest run src/watchlists src/read-key-access.test.ts`: 3
  files, 23 tests passed (real SQLite; profile scoping, sealing, limits,
  read-key list allowed and changes refused).
- loot-core `src/server/watchlists`: 2 passed. CLI `market.test.ts`: 6 passed.
- web `src/components/portfolio src/components/appSearch CommandBar`: passed
  (watchlistRows and WatchlistsPage tests included).
- `yarn typecheck` clean; `yarn lint:fix` clean except the existing
  `bin/check-plaid-environment.test.mts` error.
- e2e `watchlists.test.ts` (desktop, star, phone) in the Playwright 1.61.1
  image against fresh e2e servers; VRTs generated for it, and the changed
  portfolio snapshots (portfolio page with the Watchlists link, desktop and
  phone; security page with the star) regenerated, then the three files rerun
  without updating: 15 passed.
- Exercised on `yarn start:test-server` (5007, fixture market data, a
  throwaway vault key) with Playwright: make a list, add two tickers, a note
  and a target, sort by price, reload, the star on a security page, phone
  width.

## Left out

- Price alerts on targets (stored for them), the trade log, an MCP question.
- Names of tickers in the table: an item keeps only the ticker and kind.
