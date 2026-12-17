---
slug: w9-3-suggested-budget
status: done
created: 2026-12-17
---

# Budget from your spending

## Purpose

A new budget starts empty, and "set to 3 month average" fills it with figures
that a single large purchase, a half-covered month or a yearly bill makes wrong.
The person gets one suggested amount per category from their own months, sees why,
changes what they like, and only then puts it in the budget.

## Requirements

- From the Budget page: a suggestion per spending category, with its reason. Any
  amount can be changed or left out. Nothing is written before confirming, Undo
  takes all of it back, and an amount already budgeted stays unless chosen.
- It says what it rests on: full months only, the running month and partly
  covered months left out, uncategorized spending with a link to Review, refunds
  taken off, moves between budget accounts not counted, yearly and quarterly bills
  spread, scheduled payments as a floor for their month, the total beside income.
- With too little history it says so and offers less.
- It teaches: a usual month, the range, how steady, what was out of line.
- Everything is worked out on the device. Nothing is sent to an AI.

## Decisions

1. **How much (owner, 2026-12-17)**
   Decision: a usual month without one-offs, plus 10%, rounded up to the next 5.
   Trade-off: goes over less often than the bare average, and says a little less
   about real spending. What is the same every month, and bills, get no room.
2. **Which months it fills (owner, 2026-12-17)**
   Decision: the one month it was opened from. "Copy last month" does the rest.
   Trade-off: one more step a month; a year at once would assign money not here yet.
3. **Comparing with other people (owner, 2026-12-17)**
   Decision: left out. The owner saw it in the mockup, with the figures of the US
   Bureau of Labor Statistics, and chose only their own history.
4. **Where it is worked out**
   Decision: pure functions in `loot-core/src/shared/suggested-budget/`, fed by the
   client from live queries, so keeping a one-off answers at once.
   Trade-off: rejected goal templates (`#template average`), which write notes and
   budget again every month, and widening `set-N-month-avg`, which cannot explain
   itself or be changed before it writes.

## Milestones

### 1. Suggest, look over, apply

- Change: `/budget/suggest`, opened from "Fill the month", and the handler
  `budget/set-amounts`.
- Acceptance: the list, the months it rests on, and Apply with one Undo.
- Verification: `yarn workspace @actual-app/core run test suggested-budget`, the
  page's tests, the page on the demo budget.

### 2. What each category teaches

- Change: a category opens to its months, its range, what was out of line and the
  purchases behind it, each to keep or leave out.
- Acceptance: keeping a one-off changes the amount and the totals.
- Verification: the page's tests, the page on the demo budget.

## Out of scope

- Public reference figures (decision 3). Income budgets. Filling later months.

## Risks

- A bank account connected again starts anew, so months before it can read as
  partly covered. It then offers fewer months, never wrong ones.

## Progress

- [x] Milestone 1 (2026-12-17)
- [x] Milestone 2 (2026-12-17)

## Surprises

- The demo budget has one full month, so it shows the "too little history" state
  only. The e2e tests fill an empty budget with an invented half year instead
  (`packages/desktop-client/e2e/spending-history.ts`).
- The largest purchase of a month out of line is not always the odd one: a rent
  nobody scheduled is larger than a repair beside it. What most months have too is
  never a one-off.
