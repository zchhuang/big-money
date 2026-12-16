# 2026-12-15 — The Schedules page as a list by date (w4-schedule-list)

- **Task:** W4.3 M3; third of four changes towards the new Schedules page (the
  owner picked prototypes A and C). Branch `claude/w4-schedule-list`, stacked on
  `claude/w4-schedule-kind`. Figures L037, kinds L038.
- **Changes:** one page for desktop and phone (`components/schedules/`), in
  place of the table and the separate phone page: the month's totals, "Found for
  you" with Accept and Dismiss in place, filters, and the schedules grouped by
  when they are due. `expectedRows.ts` decides what is listed where;
  `getNextExpected` in `schedule-month.ts` finds the next date once a month is
  paid. `SchedulesTable` is now only the picker for linking a transaction.
- **After review:** Post and Skip act on the date the row shows, checked again
  by the engine (L039); other rows say why not. Dates of the last 12 months
  with no payment linked are listed, folded. A recurrence with no dates left is
  with the completed ones. Search finds dates in the owner's format.
- **Checks:** see the PR's Testing section.
- **Limits:** posting or skipping from an account's page still acts on the
  schedule's next date, whichever expected payment was chosen there. the calendar view comes next. "Next due in … or later" has no
  total, because its rows are different months' payments.
