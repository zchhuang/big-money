---
name: what-changed
description: Explain why a figure in Big Money moved - net worth, spending, a category, or a subscription's price. Use for "what changed", "why is my net worth down", "why did I spend more", "which subscriptions went up".
---

# What Changed

Use the `big-money` tools, by the rules of the `ask-my-finances` skill.

- **Net worth:** `net_worth_change` for each month in question. Accounts added
  and `unexplained` moved the total without a gain or a loss: name them apart.
  A payment from a bank account to a card or loan moves both and changes nothing.
- **Spending:** `spending` by category for both periods, the same number of days
  in each. Find the few categories that make up most of the difference, then look
  inside those, by month or account, or by payee and single transactions if they
  are shared.
- **Subscriptions and bills:** `price_changes`. An entry with `usuallyVaries`,
  such as electricity, is no price rise.

Start with the difference and its two dates. Give the causes from largest to
smallest until most of it is explained, and say how much is left unexplained.
State what the figures show; call a reason a guess when it is one.
