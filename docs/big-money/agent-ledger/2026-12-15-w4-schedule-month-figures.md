# 2026-12-15 — Work out a month of scheduled payments (w4-schedule-month-figures)

- **Task:** W4.2, first of four changes that put the owner's chosen Schedules
  layouts (list and calendar) on one page. Branch
  `claude/w4-schedule-month-figures`.
- **Changes:** `getScheduleMonth` lists every date a schedule falls on in a
  month, says whether each is paid, overdue, due, upcoming or unmatched, and
  totals payments and income. Pure functions, no screen yet. Decision L037.
- **Changed in review:** payments were first matched inside one month, which
  counted some twice. `schedule-matching.ts` now matches a schedule's whole
  history once, and random histories with known answers
  check it. A second review found that a missed payment paid double stayed owed
  and that steady early payers read a period behind; the whole run is now judged
  together.
- **Found while reading:** when a late payment arrives, the app moves the
  schedule to its next date from today, so an unpaid date in between is passed
  over in silence. Here it shows as `unmatched`. The engine is unchanged.
- **Checks:** see the PR's Testing section.
- **Next:** kind, the list view, then the calendar and the switch.
