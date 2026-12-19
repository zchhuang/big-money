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
- **On T1 and T2:** the page calls T1's `findSortItems`, then `suggestBudget`
  with `window` (3/6/12, shown on Look back), `lookBack: 12`, `sorted` (each
  item's choice, or its suggestion until chosen) and `outsideGroups`.
  `setupModel.ts` only shapes the result for the page. A seasonal month
  (`seasonalMonthId`) called yearly is spread but gets no yearly schedule.
  Writing goes through T2's `budget/setup`; unit tests stub it, the e2e test
  uses the real one. The interim finder built before T1 merged was deleted.
- **Found:** Undo after "Open the budget" returns to the setup page, as Actual's
  undo restores the page a change was made on; the e2e test goes back to
  Budget to check.
- **Checks:** in the PR.
- **Not verified:** the owner's budget; 3440 wide.
