# 2026-12-29 — Budget Check judges no budget of a month that has none (claude/budget-check-new-month)

- **Task:** the daily improvement run of 2026-12-29. On the first of a month,
  before it is filled, every budget is 0. Budget Check still judged them: "3 of
  20 budgets don't match how you spend. The other 17 are fine", and one button
  set the 2 it flagged as rising, which would pass for the month's budget.
- **Changes:** with nothing budgeted in the month, `CheckContent` says "No
  budget for January" and shows no panels. `NoBudgetActions` offers "Set up from
  your spending" and "Fill the month", the buttons Over time and Table have.
- **Decision:** a month has a budget when Over time's total for it is over 0,
  so the tabs agree. The check itself (`budget-check.ts`) is unchanged.
  DESIGN.md, Budget: The Check.
- **How it was found:** the web app run with its clock on January 1, 2027
  (`faketime -f '+69h'` before the Playwright script). The server's clock was not
  moved, so it refused the alert reports of that day, as it should.
- **Also looked at:** 29 pages of 1.15.1 today, desktop and phone, and 12 on
  January 1, desktop: nothing else wrong.
- **Not changed:** the Table tab still flags rising and lumpy categories in such
  a month; those are about spending, not the month's budget.
- **Checks:** in the PR.
- **Not verified:** the owner's budget, and a tracking budget.
