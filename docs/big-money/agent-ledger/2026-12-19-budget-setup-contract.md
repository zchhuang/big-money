# 2026-12-19 — Budget setup: design and contract (claude/budget-setup-contract)

- **Task:** the owner asked to investigate a budget onboarding flow from past
  spending, with one-offs kept out of the monthly budget but still tallied
  (W9.3). A design doc with a mockup came first; the owner said "Go for budget
  onboarding", taking its recommendations (L064, D1–D7).
- **Changes:** M0 of `plans/w9-3-budget-setup.md`, the shared contract only:
  setup types in `shared/suggested-budget/models.ts`, two synced preferences
  read through `shared/outside-month.ts`, the `budget/setup` handler's
  signature (`server/budget/setup.ts`, not built), and the routes
  `/budget/setup` and `/budget/one-offs`, which open `/budget` until built.
- **Found in the design:** no single figure tells one-offs apart. On invented
  data the median gives 0 for a yearly premium, the mean counts a repair, and
  a transfer to a brokerage reads as 833 a month of spending. Sorting first,
  then L057's figure, holds.
- **Checks:** in the PR. No change on screen.
- **Not verified:** the owner's budget.
