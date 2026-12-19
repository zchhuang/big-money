---
slug: w9-3-budget-setup
status: in-progress
created: 2026-12-19
---

# Budget setup from a year of spending

## Purpose

A budget made from past months is wrong when one-offs, yearly bills and money
moved to investments are counted as monthly spending, and the starter budget
(#185, `w9-3-suggested-budget.md`) forgets every choice when its page closes.
Setup looks back over 12 months, lets the person sort what was not usual, sets
one month's amounts from what is left, and keeps one-offs and moved money in a
group outside the month, where a yearly tally counts them.

## Requirements

- The owner: "a budget onboarding flow … look into past transactions per
  category / group in order to understand what a good budget is. There is going
  to be one off transactions that we don't want to include in the monthly
  budgets but may want to tabulate otherwise."
- Review the history; show per group and category what was typical, with the
  range and the outliers; mark or confirm one-offs and yearly costs; an amount
  per category with its reason; accept or adjust; set up in one step that Undo
  takes back. Desktop and phone. Facts and the person's choices, never advice.
- One-offs stay out of the monthly budget and the suggestions, are still
  counted and reported, and are marked only by the person.

## Decisions

L064 holds them (D1–D7), taken from the design doc's recommendations on
2026-12-19. Design doc and mockup: the "Budget setup from past spending"
artifact.

## Milestones

M0 goes first and alone. T1–T4 then run in parallel, each in its own files;
T5 follows T1 and T2.

### M0. Contract

- Change: the types in `shared/suggested-budget/models.ts`, the preferences and
  their readers in `shared/outside-month.ts`, the `budget/setup` handler with
  its signature only (`server/budget/setup.ts`), the routes `/budget/setup` and
  `/budget/one-offs` (they open `/budget` until built), L064.
- Acceptance: nothing changes on screen; the types compile; the readers are
  tested.
- Verification: `outside-month.test.ts`, `BudgetSetupPage.test.tsx`,
  `yarn typecheck`.

### T1. Analysis (loot-core, pure)

- Owns: `shared/suggested-budget/` except `models.ts` (types change only with
  the coordinator); a new `classify.ts`.
- Change: read 12 full months, a usual month from the last 6 (or 3, or 12);
  `usual` gains the median and the 25th and 75th percentiles; `SortItem`s for
  off-budget transfers, a payment alone in a quiet category, one a year apart,
  one far above its category, a month that stands out; sorted payments
  (`SORTED_SPENDING_PREF`) and groups outside the month leave the suggestion; a
  yearly payment seen once is spread when sorted `yearly`.
- Acceptance: on invented data, each row of the design doc's comparison table
  comes out as the doc says.

### T2. Setup write (loot-core server)

- Owns: `server/budget/setup.ts` and its test.
- Change: `setUpBudget` in one batch: the group outside the month and its two
  categories if missing (named "Outside the month", "One-offs", "Moved to
  investments"), the group id added to `OUTSIDE_MONTH_GROUPS_PREF`, the choices
  merged into `SORTED_SPENDING_PREF`, past one-offs and moved money moved only
  with `moveExisting`, a yearly schedule per `YearlyCost`, the amounts. Nothing
  is written when an amount differs from `was` or a category is gone.
- Acceptance: one Undo takes all of it back; running it twice makes one group.

### T3. Setup page (desktop-client)

- Owns: `components/budget/setup/`, `e2e/spending-history.ts` (to 12 months),
  DESIGN.md "Budget Setup".
- Change: four steps, Look back, Sort, Amounts, Set up, as in the mockup;
  desktop and phone; "Set up from your spending" on an empty budget. Reuses
  `components/budget/suggest/` by import.
- Acceptance: on the demo budget with the 12 invented months, sorting changes
  the amounts, Set up writes them, Undo takes them back.

### T4. Readers skip, tally shows

- Owns: `components/budget/one-offs/`, `shared/budget-month-shares.ts`, the
  month line's totals, the budget alerts evaluator, DESIGN.md "One-offs This
  Year".
- Change: groups outside the month and sorted payments leave "Where it went",
  the month line and alerts, with a row of their own where totals must add up;
  `/budget/one-offs` tallies them by category and month for a year.
- Acceptance: with a one-off in the group, no alert, the month line does not
  count it, the tally does.

### T5. After setup

- Change: the Review lane suggests "Looks like a one-off" for a new large
  payment; "Fill the month" reads the sorted payments.
- Waits for: T1, T2.

## Out of scope

- Several months at once (L057's one month stays). Income budgets. Figures of
  other households.

## Progress

- [ ] M0 contract
- [ ] T1 analysis
- [ ] T2 setup write
- [ ] T3 setup page
- [ ] T4 readers and tally
- [ ] T5 after setup
