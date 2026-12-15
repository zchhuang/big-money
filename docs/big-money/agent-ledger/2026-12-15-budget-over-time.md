# 2026-12-15 — Budget over time (claude/budget-over-time, W9.1)

- **Task:** the owner picked prototype C, every group on its own, under an
  overall chart. Budget keeps all it could do.
- **Changes:**
  - `/budget` is the new view (`components/budget/overTime/`); the table moved to
    `/budget/table` on both widths and is otherwise unchanged. Both share the
    month (`budget.startMonth`).
  - `overTimeModel.ts` is pure. Totals are the sheet's own cells, so they agree
    with the table; what the named groups do not explain is "Everything else".
    Hidden categories and groups are counted and said so.
  - `MonthColumns.tsx` is plain HTML, not `StackedMonthsChart`: its columns are
    buttons, and each month has its own budget line.
  - Two menus moved out of the table so both views share them:
    `useMonthActions.ts` and `ToBudgetMovementMenu.tsx`.
- **Left in the table only:** adding, renaming, hiding and sorting, notes,
  per-category averages and templates, and income budgets (tracking).
- **E2E:** `createTestFile()` ends on the table, where the older tests start;
  `goToBudgetOverTimePage()` opens the new view.
- **Review fixes:**
  - Offline, react-query held back reads that need no network.
    `queryDefaults.ts` (in #117) sets `networkMode: 'always'` for every query
    and change, and the tests' client uses it too.
  - `layOutColumns.ts` is the bars' geometry, with refunds below zero.
  - `isOverspent` is per category and opens a group in both budget types;
    `overspent` stays envelope only, for the Cover button.
  - E2E: `InitialFocus` takes the focus one tick after a menu opens, so
    `fillMove()` waits for it; typing sooner lost the category.
- **Checks:** see the PR's Testing section.
