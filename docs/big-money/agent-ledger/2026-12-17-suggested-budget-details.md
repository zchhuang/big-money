# 2026-12-17 — What is usual, per category (claude/suggested-budget-details)

- **Task:** milestone 2 of `plans/w9-3-suggested-budget.md` (W9.3): teach what a
  usual month is and what was out of line. Built on the first milestone's branch.
- **Changes:** in `components/budget/suggest/`, a category opens to its months,
  its usual range, the purchases that put a month out of line and what is
  scheduled. "Count it" puts a purchase back into the usual month, and the
  amounts and totals follow. `getSteadiness` in loot-core says how steady it is.
- **Decisions:** the choice to count a purchase lasts as long as the page is open
  and is not stored. An amount typed by hand stays when a purchase is counted.
- **Checks:** in the PR. Invented data on throwaway servers only.
- **Not verified:** the owner's budget, a real iPhone, the Mac app.
