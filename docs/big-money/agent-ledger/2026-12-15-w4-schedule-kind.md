# 2026-12-15 — Say what kind a schedule is (w4-schedule-kind)

- **Task:** W4.3 M3, the "what kind" part; second of four changes towards the
  new Schedules page. Branch `claude/w4-schedule-kind`, stacked on
  `claude/w4-schedule-month-figures`. Decision L038.
- **Changes:** a synced `kind` on schedules (additive migration), a Kind field in
  the edit form on desktop and phone, and `getScheduleKind`, which adds what the
  data says and the one guess, a loan payment. Month totals now count a loan
  payment as a payment.
- **Checks:** see the PR's Testing section.
- **Limits:** the CLI and the public API do not read or set the kind. Not tried
  with two devices syncing; the column goes through the same synced update as
  the schedule's other settings.
