---
name: monthly-money-review
description: Go through one month of the person's money in Big Money - budget, spending against the month before, net worth, bills and what needs attention. Use for "monthly review", "how did last month go", "close the month".
---

# Monthly Money Review

Use the `big-money` tools, by the rules of the `ask-my-finances` skill. The month
is the last full one unless they name another.

1. `checkup`: if a bank is not refreshing or many transactions have no category,
   say first that the month is incomplete.
2. `budget` for the month, with `months: 3`.
3. `spending` by category for the month, and again for the month before.
4. `net_worth_change` for the month.
5. `upcoming`, and `price_changes` with `months: 2`.

Write at most one screen:

- **In short:** spent against budgeted, income, and net worth's change.
- **What stood out:** the three largest differences from the month before, with
  both figures. Skip small ones.
- **Over budget:** each category and by how much.
- **Coming up:** what is due and when; any price that went up.
- **To do:** only what waits for them, with the page of the app to open.
- **Not counted:** what the figures leave out.
