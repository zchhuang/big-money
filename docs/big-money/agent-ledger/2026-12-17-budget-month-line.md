# 2026-12-17 — Budget opens on the month as a line (claude/budget-visual-design-f2e055)

- **Task:** a design track for the Budget page (W9.1). Three directions were
  mocked up on demo figures; the owner picked "the month as a line", without a
  donut. Plan: `plans/budget-month-line.md`; this is step 1 of 3.
- **Changes:** `shared/budget-month-line.ts` (spending by day, bills, a usual
  month, how the month stands) and, in `components/budget/overTime/`, the
  sentence, the line and "Still due" above the charts that were there. On a
  phone the buttons moved below them.
- **Decisions:** L054, and DESIGN.md "Budget: The Month As a Line". The owner did
  not say what happens to the table, so it stays its own tab.
- **Limits:** the sentence compares with this month's budget, as the header does,
  so a large bill paid from money saved in earlier months reads as over. "Usual"
  is three months, whole ones or not. A schedule's category is not shown: none is
  stored.
- **Checks:** in the PR. Run on the demo budget on port 5007 only.
- **Not verified:** the owner's budget, a real iPhone, the Mac app.
- **Remaining:** steps 2 and 3 of the plan.
