# 2026-12-17 — A budget from past spending (claude/starter-budget-from-history-db66c3)

- **Task:** the owner asked for a basic budget made from earlier months, with
  some teaching about what is out of line. A mockup and three questions came
  first. Plan: `plans/w9-3-suggested-budget.md`; this is milestone 1 of 2 (W9.3).
- **Changes:** `shared/suggested-budget/` in loot-core (the calculation), the
  handler `budget/set-amounts`, the page `/budget/suggest`, and one item in
  "Fill the month".
- **Decisions:** L057, and DESIGN.md "Suggested Budget". The owner chose a usual
  month plus 10%, one month at a time, and no figures of other households.
- **Found on the way:** the largest purchase was taken for the odd one even when
  it was the rent. What most months have too is now never a one-off.
- **Limits:** a purchase left out can only be seen as a sum, and not counted
  again; that is milestone 2. Amounts are typed by hand until then.
- **Testing note:** without `E2E_USE_BUILD`, Playwright reuses whatever runs on
  port 3001, which can be another session's app. Use the built app.
- **Checks:** in the PR. Invented data on throwaway servers only.
- **Not verified:** the owner's budget, a real iPhone, the Mac app.
