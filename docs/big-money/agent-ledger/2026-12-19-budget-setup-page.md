# 2026-12-19 — Budget setup page (claude/amazing-murdock-3ea2fb)

- **Task:** W9.3 track T3 from `plans/w9-3-budget-setup.md`: build
  `/budget/setup` in four steps (Look back, Sort, Amounts, Set up) on the
  contract from L064, with the owner's D1–D7. D7: the box that moves past
  one-offs is off by default.
- **Changes:** `components/budget/setup/` replaces the redirect;
  "Set up from your spending" sits in `budget/overTime/MonthActions.tsx` and
  shows when the month has nothing budgeted. `e2e/spending-history.ts` gains
  `addYearOfSpending` (12 invented months with a yearly premium, a repair, a
  plumber and transfers to an off-budget account); new e2e and VRT specs;
  DESIGN.md "Budget Setup".
- **Interim, until T1 and T2 merge:** `findSortItemsInterim` in `analysis.ts`
  finds payments to sort (off-budget transfers, a category's only payment,
  payments far above usual) and `applyChoices` applies choices before
  `suggestBudget`. The 3/6/12 window picker is not shown, because the engine
  is fixed at 6 months. `budget/setup` is stubbed in unit tests, and the e2e
  test of Set up and Undo is `fixme` until T2's handler lands.
- **Checks:** in the PR.
- **Not verified:** writing and Undo against the real handler (needs T2); the
  owner's budget.
