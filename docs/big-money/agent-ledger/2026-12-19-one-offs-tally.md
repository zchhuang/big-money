# 2026-12-19 — Outside the month in the readers, and the one-offs tally (claude/blissful-colden-07b132)

- **Task:** track T4 of `plans/w9-3-budget-setup.md` (W9.3, L064).
- **Changes:**
  - `shared/one-offs.ts`: what a month leaves out (`OutsideMonth`), the query
    for sorted payments, and the year's tally (`buildOneOffsTally`).
  - "Where it went" (`shared/budget-month-shares.ts`): groups outside the
    month and sorted payments leave their rows for one "Outside the month"
    row, which links to the tally. The rows still add up to Actual's total.
  - Month line (`shared/budget-month-line.ts`, `overTime/useMonthLine.ts`):
    spent, a usual month, the budget and the bills to come leave them out.
  - Budget alerts (`shared/budget-alerts.ts`,
    `server/financial/budget-alerts.ts`): no alert for a category outside the
    month; sorted payments and the group leave the month's own figures.
  - `/budget/one-offs` (`components/budget/one-offs/`): the sentence, the
    table by category and month, the payments, a year picker. Desktop and phone.
- **Decision:** a payment counts as moved money when it was sorted `moved`,
  or is a transfer to one of the person's own accounts. Everything else
  outside the month is spent. Sorted `yearly` payments leave the month but are
  not tallied: they belong to a yearly schedule (D6).
- **Touched outside T4's files:** the `/budget/one-offs` row of
  `setup/BudgetSetupPage.test.tsx` (M0) had to go, since that address no
  longer redirects; the setup row is unchanged.
- **Checks:** unit tests in loot-core and desktop-client, an e2e test, and VRT
  in Docker (new snapshots for the tally; the existing Budget snapshots pass
  unchanged). Commands and results are in the PR.
- **Header, chart and Cover (coordinator's go-ahead):** `leaveOutOfMonths`
  in `shared/one-offs.ts` takes what is outside the month out of the
  months' spent and budgeted, the chart's stacks and `overspent`.
  `OverTimeContent` gives that budget to the header, the line, Month by month
  and `MonthActions` (not edited; T3's file); "Where it went" keeps the budget
  as it is for its own row. With nothing outside, the same object comes back.
- **Left:** a sorted payment in a hidden group is not taken out of the
  months' figures; the per-group charts inside "Where it went" still count
  sorted payments.
