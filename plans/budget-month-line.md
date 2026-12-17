# Budget: the month as a line

The owner chose this direction on 2026-12-17, from three mockups. The design is in
[DESIGN.md](../DESIGN.md) ("Budget: The Month As a Line"). The table stays at
`/budget/table`. Each step is one pull request that stands on its own.

1. **The answer, the line and what is still due.** Done (#180). `shared/budget-month-line.ts`
   works out the figures; the section sits above today's charts.
2. **Where it went.** Done. One bar a group, largest first, that opens to its
   categories: share of spending, spent, what is scheduled drawn hollow, a tick
   for the budget, and what is left after bills. It takes the place of "by group"
   and of the group panels, and keeps their actions (assign, cover, move, open
   the transactions). It needs a category for each schedule: from its rule, or
   else from its last payment, or else "no category yet". Still due then shows
   it too.
3. **Twelve months, and each category's own.** Seven months become twelve, and
   an opened category shows its history. `buildOverTime` has to return months by
   category.

Done when the page answers, without opening the table: is this month fine, where
did the money go, what is still to come, and what changed over the year.
