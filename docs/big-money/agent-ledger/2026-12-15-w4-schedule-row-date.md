# 2026-12-15 — Post or skip the date an account's row shows (w4-schedule-row-date)

- **Task:** W4.3 M3, follow-up to the new Schedules page. Branch
  `claude/w4-schedule-row-date`, stacked on `claude/w4-schedule-calendar`.
- **Changes:** posting or skipping from an account's page, on desktop and phone,
  passes the row's date through the engine's check (L039). Before, it used the
  schedule's next date, so a bill paid days early could be paid twice. The
  phone's four copies of the row menu are now one, `useOpenPreviewMenu.ts`.
- **Checks:** see the PR's Testing section.
- **Limits:** a date paid days early still has its "Upcoming" row in the account
  until the app moves the schedule on. Only posting it again is refused.
