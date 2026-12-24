# 2026-12-24 — Budget check no longer suggests 0 for trips, bills and savings (claude/budget-check-lumpy)

- **Task:** the first of the daily improvement runs the owner asked for on
  2026-12-24 (W9.3). Found by walking the app on an invented household: Check
  called Travel "mostly unused" and offered to set it to 0, though its three
  trips had spent almost all of the year's budget, and "Set 5 suggested
  budgets" would have set it, and an emergency fund, to 0 in one press.
- **Changes:**
  - `shared/budget-year-grid.ts`: a large last month no longer rules out
    `lumpy` when the year had large months before it. Two or more large months
    in a row up to the last are still a change. `unused` now needs the average
    month to be under 60% of the budget too, so a quarterly bill budgeted by
    the month is fine. New `average` in the stats.
  - `shared/budget-check.ts`: an unused budget is lowered to the average month
    plus 10% when that is more than the usual one. "Set all" leaves out a
    budget it would empty; its own row can still set it.
  - The row of a budget never spent says "Nothing spent. Keep it if you are
    saving up."
- **Also:** the Table tab's filters use the same flags, so their counts change
  with it. `todos.md` item 2 (T5) was already built on 2026-12-21; ticked.
- **Checks:** in the PR.
- **Not verified:** the owner's budget.
