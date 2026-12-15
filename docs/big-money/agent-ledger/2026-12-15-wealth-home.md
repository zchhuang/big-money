# 2026-12-15 — Wealth is the home page (wealth-home, W9.1)

- **Task:** build the home page the owner chose from three prototypes (the
  balance sheet). Branch `claude/wealth-home`.
- **Changes:**
  - New `/wealth` (`components/wealth/`): `wealthModel.ts` and
    `buildAccounts.ts` are pure and hold the rules; `queries.ts` reads;
    `useWealth.ts` joins.
  - Wealth is first in the menu and the start page for anyone who never chose
    one. Before, the fallback was the first page in the menu after Review.
  - Phone tabs are Wealth, Budget, Review, More. Accounts and Reports moved to
    More (two taps); an account also opens from Wealth in two taps.
  - New synced preference `wealth-class-<account id>`.
  - e2e: a new budget opens on Wealth, so `createTestFile` goes on to Budget
    (`goFromHomeToBudget`).
  - After review: each server answer stands alone, the budget's total
    counts over a bank reading that differs (the rules are in
    ARCHITECTURE_LEDGER.md), fewer re-links are certain, recent changes skip rows a
    newer link also brings in, and phones open the saved start page.
- **Checks:** see the PR's Testing section.
- **Gotcha:** `yarn typecheck` writes over the bundled
  `packages/sync-server/build`; build the server after it, before e2e runs.
- **Limits:** a connected loan's past is unknown, so the chart holds its latest
  balance and changes leave it out. Not driven against a live Plaid link.
