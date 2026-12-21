# 2026-12-21 — Budget setup: after setup, track T5 (claude/budget-setup-after-934ad9)

- **Task:** T5 of `plans/w9-3-budget-setup.md` (W9.3, L064), the last track: new
  large payments get setup's choice in the Review lane, and "Fill the month"
  remembers the choices.
- **Changes:**
  - `findNewPayments` in `shared/suggested-budget/classify.ts`. `findSortItems`
    only reads full months, so a payment of this month was never found; it now
    takes `withRunningMonth`, which setup leaves off.
  - `server/budget/sort-payment.ts` with `budget/sort-payment` and
    `budget/remember-spending`. The parts shared with setup moved out of
    `setup.ts` unchanged: `outside-month.ts` (the group, the prefs and their
    first write) and `yearly-schedules.ts`.
  - `components/review/NewPayments*`: "Not like the others" in the lane and
    under To review on a phone.
  - `useSuggestedBudget` reads the sorted payments and the groups outside the
    month; `suggestBudget`'s `countedOneOffs` is gone, since `sorted` says it.
  - `sync-events.ts` reads the synced prefs again when the `preferences` table
    changes.
- **Decisions:** in L064, "After setup". A new payment is one of the last 30
  days. Dismissals are kept in a new synced pref, `budget-dismissed-spending`.
- **Found on demo data:** a monthly bill that began lately stands far above its
  empty months, so it is not asked about when the payee was paid about the same
  before; and "1200× a usual month" of nothing now reads "Most … months have
  nothing", in setup too (`times: null`).
- **Found:** a pref written by a handler, by Undo or by another device was not
  read again by the open app (`sync-events.ts` only watched `prefs`, a
  different table). So after budget setup, Budget did not know the group
  outside the month until the budget was reopened. Fixed here.
- **Limits:** like transfers and refunds, these payments are not in the "Needs
  you" counts. Under 1800px the lane is a drawer opened from the "Needs you"
  button, which is only there when a transaction needs a category. A payment
  with no category yet is asked about once it has one.
- **Checks:** in the PR.
- **Not verified:** the owner's budget.
