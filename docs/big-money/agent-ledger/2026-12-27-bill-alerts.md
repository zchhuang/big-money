# 2026-12-27 — Alerts for bills that need attention (claude/bill-alerts)

- **Task:** the daily improvement run of 2026-12-27; ROADMAP W10.4, next after
  budget alerts.
- **Changes:** a new alert type, `bill.attention`: the paying account looks too
  low for a bill due within 3 days, or a bill is more than 3 days late. Pure
  rules in `shared/bill-alerts.ts`, sent by `alerts-bills-report` to
  `POST /alerts/bills`, shown in the inbox, pushed to phones, and switched in
  Settings, Bill alerts (on by default). `alert-reports.ts` (app) and
  `app-reports.ts` (server) hold what it shares with budget alerts;
  `useBudgetAlerts` is now `useAlertReports`. L073.
- **Limits:** checked only while the app is open somewhere. Bills outside
  Expected payments are not known. What to tell was the coordinator's choice and
  can be changed.
- **Checks:** in the PR.
- **Not verified:** the owner's budget, and a push on a real phone.
