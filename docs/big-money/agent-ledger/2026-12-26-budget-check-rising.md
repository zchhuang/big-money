# 2026-12-26 — Budget Check leaves rising spending its budget covers alone (claude/budget-check-rising)

- **Task:** the daily improvement run of 2026-12-26. A category up 15% on the
  three months before was listed as Rising even when its last 3 months were
  within its budget, and "Set N suggested budgets" raised it (100 to 110 for
  spending of 94), or lowered a much larger budget under the same heading.
- **Changes:** `buildBudgetCheck` lists rising spending only when its last 3
  months are over the budget. A budget that is also mostly unused is listed
  there instead, and its suggestion covers the last 3 months and never raises
  the budget. The panel's line says so. DESIGN.md, Budget: The Check.
- **Limits:** the year grid's Rising filter and flag are unchanged: they
  describe the spending, not whether the budget fits.
- **Checks:** in the PR.
- **Not verified:** the owner's budget.
