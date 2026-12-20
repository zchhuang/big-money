# 2026-12-20 — Budget check tab (claude/budget-check)

- **Task:** the owner's second pick from the Budget table directions
  (https://claude.ai/artifact/2esRgsvewMBoDoqZgyPLe3): C, the budget check,
  as a view of its own. Stacked on `claude/budget-year-grid` (PR 218).
- **Changes:**
  - `shared/budget-check.ts` (loot-core): sorts the year grid's categories
    into over / rising / unused / lumpy, each under its first flag, with a
    budget to set (usual + 10%, last 3 months + 10% for rising, rounded up
    to 10). Pure, with tests.
  - `shared/budget-year-grid.ts`: a `lumpy` flag, `lastThree` and `budget`
    per category, and a category is judged from its first month with a
    budget or spending (so a new one is not "mostly unused" or "lumpy").
    Large months up to the last count as a change, not a lump.
  - `components/budget/check/` at `/budget/check`, a third tab "Check".
    Setting goes through `budget/set-amounts`, so one undo takes back a
    "Set all".
- **Checks:** loot-core unit tests, `e2e/budget-check.test.ts` and
  `e2e/budget-year-grid.test.ts`, `budget-over-time.test.ts` on the host.
  VRT not run in Docker.
- **Left:** the demo budget has too little history to show most kinds.
