# 2026-12-17 — Equity entered by hand, for a stock plan at Carta (carta-equity)

- **Task:** the owner asked to add a private-company stock plan held at Carta
  by hand, with an estimated value, and to keep the grant document securely;
  then for a vesting display under Accounts. Branch `claude/carta-equity`.
- **Owner's choices:** all grant kinds (options with a strike, RSUs, shares
  owned); net worth counts vested shares, options less their strike (never
  below zero); documents are kept only, never read; approach A, a manual
  source through the financial module (L060).
- **Server:** `packages/sync-server/src/equity/` (vesting, schema and
  migration `1798650000000-equity`, repository sealed with the vault key,
  source batch, service, router at `/equity`), refreshed when a profile's
  financial store opens. Generic rule in `financial/portfolio/overview.ts`:
  holdings whose securities are all `private company` are never "price old".
- **App:** loot-core handlers `equity-*` (`server/financial/equity.ts`); the
  Equity page in `desktop-client/src/components/equity/`, at
  `/accounts/equity`, linked from the account list (desktop and phone) and app
  search. A new company's account joins the open budget off budget at once; a
  budget without it shows "Add to this budget".
- **Checks:** `yarn typecheck` and `yarn lint:fix` clean;
  `vitest run src/equity src/financial/portfolio` (sync-server) 298 passed;
  `vitest run src/components/equity` (web) 2 passed. Mutation check: dropping
  the private-company staleness rule fails the service test. Exercised with
  Playwright on a throwaway server (ports 3022/5027, invented data in a scratch
  folder, never 5006): company and three grants entered through the forms,
  figures checked by hand, the account in two demo budgets, Late mode, 1440,
  2560, 3440 and phone widths. Screenshots in `docs/pr-evidence/carta-equity/`.
- **Not checked:** uploading and opening a document in a browser (covered by
  the service and router tests only); the e2e and VRT suites (CI).
- **Limits and follow-ups:** a tracked account's opening row is dated by the
  snapshot's UTC day, so in a US evening a new company counts from the next
  local day (Plaid investment accounts behave the same). L055's automatic add
  only looks at Plaid connections.
