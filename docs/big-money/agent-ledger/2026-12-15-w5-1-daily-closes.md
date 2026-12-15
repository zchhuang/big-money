# 2026-12-15 — Keep one closing price per security and day (w5-1-daily-closes)

- **Task:** groundwork for the new Portfolio screens (W5.1), branch
  `claude/w5-1-daily-closes`. Server only. The owner is choosing a layout; both
  prototypes need a day change.
- **Why now:** a security's close was overwritten on every refresh, and lost
  days cannot be read again.
- **Changes:** `portfolio_close_prices`, written in `portfolio/service.ts`
  `ingestSecurity` and read by `portfolio.closePrices()`. Decision L033,
  contract in FINANCIAL_DATA.md (Daily closing prices). L032 is left for the
  open wealth PRs, whose L031 is already taken on main.
- **Checks:** see the PR's Testing section.
- **Found on the way:** Vitest's transform cache (`node_modules/.vitest-cache`,
  on by default) keeps an old expansion of the migrations glob in
  `src/migrations.ts`, so in a reused checkout a new migration's table is
  missing in `router.test.ts`. Running with `--fsModuleCache=false` shows the
  real result; a fresh checkout is not affected.
- **Limits:** starts empty at the first refresh after deploy. No HTTP route. A
  connection linked again starts a new series. Not run against a live or
  Sandbox Plaid Item.
