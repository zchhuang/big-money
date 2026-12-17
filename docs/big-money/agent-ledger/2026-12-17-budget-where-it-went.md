# 2026-12-17 — Budget shows where the money went (claude/budget-where-it-went)

- **Task:** step 2 of `plans/budget-month-line.md` (W9.1), after #180.
- **Changes:** `shared/budget-month-shares.ts` (each group's part, with its bills)
  and `shared/schedule-category.ts` (a bill's category). On `/budget`, "Where it
  went" replaces the group panels and the "by group" table; a group's months are
  inside its row. "Still due" names each bill's category.
- **Decisions:** DESIGN.md "Budget: Where It Went", and L054 on categories. "Left"
  stays the table's figure with "after bills" under it, where the mockup had only
  the second, so both views and the menus agree.
- **Limits:** a category that a payee's own rule would set is not read, so a new
  schedule that was never paid can say "no category yet".
- **Checks:** in the PR. Run on the demo budget on port 5007, where two demo
  schedules were given a category.
- **Not verified:** the owner's budget, a real iPhone, the Mac app.
- **Remaining:** step 3, twelve months and each category's history.
