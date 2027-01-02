# 2027-01-01 — Wealth says when the month has no budget yet (claude/wealth-no-budget-yet)

- **Task:** the daily improvement run of 2027-01-01. On the 1st, Wealth's budget
  panel read "0.00 of 0.00. Every category is within its balance." for a month
  nobody had budgeted, and would call each purchase after it overspent. #247
  fixed the same on Budget Check.
- **Changes:** with nothing budgeted, `BudgetPanel` shows what was spent and "No
  budget for January yet." `wealthQueries.budget` keeps the sign of the month's
  total: a month with more taken out than put in showed a budget it did not have.
- **Checks:** in the PR.
- **Not verified:** the owner's budget.
