# 2026-12-15 — Schedules on a calendar, and the switch (w4-schedule-calendar)

- **Task:** W4.3 M3; last of four changes towards the new Schedules page (the
  owner picked prototypes A and C). Branch `claude/w4-schedule-calendar`,
  stacked on `claude/w4-schedule-list`. Figures L037, kinds L038.
- **Changes:** a List / Calendar switch on "Expected payments", kept on the
  device (`schedules.view`). `ScheduleCalendar.tsx` shows any month within two
  years, the chosen day in full, and what is due next; the totals, "Found for
  you" and filters are shared with the list. `buildCalendarMonth` in
  `expectedRows.ts` makes a row of every date. Linked transactions are now a
  react-query query per start date, refreshed from `sync-events.ts`.
- **Checks:** see the PR's Testing section.
- **Limits:** an overdue date is on its own day, so each has its own row there,
  where the list joins them. Only the earliest can be posted or skipped.
