# 2026-12-19 — Budget setup: the analysis, track T1 (claude/mystifying-germain-c6c150)

- **Task:** T1 of `plans/w9-3-budget-setup.md` (W9.3, L064): the pure
  calculation behind budget setup, in `shared/suggested-budget/`.
- **Changes:**
  - `classify.ts` (new): `findSortItems` finds the payments setup asks about,
    with a reason for each: a transfer off budget (`moved`), the only payment
    in a quiet category, the same payee a year apart (`yearly`), a purchase
    far above its category (`oneOff`), and a month of many purchases far
    above the rest (`usual`).
  - `suggestBudget` takes `window`, `lookBack`, `sorted` and `outsideGroups`.
    `usual` has the median and quartiles. The history query reads whether a
    transfer's other account is off budget.
  - Contract additions, approved by the coordinator: `usual.median`, `p25`,
    `p75` and `HistoryTransaction.isToOffBudget`. L064 has the inputs.
- **Decisions:**
  - Following D2, a transfer to an off-budget account is left out of a
    suggestion by default, "Fill the month" included. It shows as a
    left-out purchase and can still be counted.
  - A month that stands out with many purchases has no single transaction id,
    so it is sorted under `seasonalMonthId(category, month)`.
  - A yearly bill already found in the history is still asked about, so that
    confirming it can make a yearly schedule (D6).
  - Car in the design's table gets 70 only if its months vary a little. At
    exactly 60 every month, L057's steady rule suggests 60, with no room.
- **Checks:** in the PR. No change to any screen's layout.
- **Not verified:** "Fill the month" with a real off-budget transfer in the
  app; the owner's budget.
