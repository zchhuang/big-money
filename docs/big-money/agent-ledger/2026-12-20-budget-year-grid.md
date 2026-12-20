# 2026-12-20 — Budget table as a year grid (claude/budget-year-grid)

- **Task:** the owner asked for a Budget table that uses the space and shows
  what Over time does not. Of three directions (mockups at
  https://claude.ai/artifact/2esRgsvewMBoDoqZgyPLe3) the owner picked A, the
  year grid, and also wants C, the budget check, as a view of its own (next).
- **Changes:**
  - `shared/budget-year-grid.ts` (loot-core): the months to read
    (`yearGridMonths`) and each category month by month with its usual month,
    months over, trend and flags (`buildYearGrid`). Pure, with tests.
  - `components/budget/yearGrid/`: the page at `/budget/table`, desktop table
    and phone list, filters. It reuses Over time's header, `AssignCell` and
    `LeftCell`. `useMonthSpending` and `useShowActivity` came out of
    `OverTimeContent` so both views share them.
  - Actual's grid moved to `/budget/classic` (title bar month count, help,
    tour, app search and the e2e page models follow it), linked from the
    table and from Over time.
- **Decisions:** history leaves out what is kept outside the month (L064),
  as Over time does; only the month chosen can be edited; months shown are 6,
  12 or 18 by window width; flags: over in at least half the finished months,
  rising 15%+, a usual month under 60% of the budget.
- **Checks:** loot-core unit tests, desktop-client budget unit tests, the new
  `e2e/budget-year-grid.test.ts`, and the budget, budget over time, categories
  and mobile budget e2e files on the host. `categories.test.ts` "adds, renames
  and moves" times out on main too. VRT not run in Docker.
- **Left:** the budget check view (C); category notes, goals and menus are
  only in the classic table.
