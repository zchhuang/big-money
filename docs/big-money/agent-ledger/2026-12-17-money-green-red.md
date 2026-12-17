# 2026-12-17 — Red and green for money (claude/money-green-red)

**Workstream:** W9, a design nit from the owner: a negative amount should not be
marked by its minus sign alone.

## Changes

- `#util/moneyColor` holds the rule: `balanceColor` (Outflow below zero) and
  `changeColor` (Inflow or Outflow by direction).
- Now colored: debts on Wealth and Accounts, desktop and phone; "out" and each
  day's figures over transactions; the Expected line; selected and filtered
  balances; Still due on Budget; group totals on Schedules; the labels of the
  "What moved it" chart; "Overspent in" on the budget table.
- Left plain on purpose, and listed in DESIGN.md ("The Red Below Zero Rule"):
  transfers, starting balances, chart axes, the budget's spent columns, text on
  a Bullion button, and the phone's overspending banner, which is a warning
  already.
- No palette change. Outflow is a coral red in both modes; a truer red would be
  the owner's decision.

## Checks

- `moneyColor.test.tsx` covers the helpers and three screens' parts.
- A script read the computed color of every signed amount on 17 demo screens at
  1440 and 390 wide, before and after. Only the exceptions above are uncolored.
- Typecheck, lint and `yarn test` (all packages) pass.
- Visual tests in Docker: 40 failed on pictures before the update, all from this
  change; 153 snapshots updated; then 241 passed and 1 skipped.

## Limits

- Portfolio, Review and the inbox were empty in the demo. Portfolio and Review
  color their signed amounts already; that was read in the code, not seen.
