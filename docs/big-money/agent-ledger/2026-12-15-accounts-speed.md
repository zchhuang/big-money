# 2026-12-15 — Measure the account pages on a large budget (claude/accounts-measure, W9.1)

- **Task:** Accounts is being redesigned (layout B) in six PRs, and must stay
  smooth with many thousands of transactions. This one measures today's pages.
- **Changes:**
  - `e2e/large-budget.ts` fills a demo budget with invented transactions, with
    transfers and splits. `e2e/accounts.speed.ts` times the account pages on
    it. `E2E_SPEED` turns it on; it is not part of the suite (README).
  - The shift-click test in `e2e/accounts.test.ts` waits for its rows.
- **Why that test failed now and then:** "Add" returns before the row is in the
  table. A row that arrives between the press and the release of the next
  click moves the one under the pointer, so nothing was cleared or locked. The
  check that the locked row was hidden passed because the table was still
  empty. Count rows; do not assert that one is absent while a table loads.
- **Checks:** see the PR's Testing section, which has the baseline times.
- **Gotcha:** sync in parts when adding many transactions. The server refuses
  one upload of 50,000, the app tries again on every load, and each account
  page then took over three seconds longer to open.
