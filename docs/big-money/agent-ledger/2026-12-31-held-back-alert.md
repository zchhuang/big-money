# 2026-12-31 — An alert for bank changes held back (claude/held-back-alert)

- **Task:** the daily improvement run of 2026-12-31; ROADMAP W10.4, next after
  bill alerts.
- **Changes:** a new alert type, `held.attention`: one alert for a budget, with
  how many changes bank sync holds back until the person acts, and in which
  accounts. `alerts-held-report` reads Review's held list and sends it to
  `POST /alerts/held`; it shows in the inbox with "Open Review", is pushed to
  phones, and is switched in Settings, Bank sync alerts (on by default). L074.
- **Shared code:** `AlertSwitch` is now the one settings switch for bill and
  held-back alerts, and `AlertSwitch.test.tsx` tests both.
- **Limits:** checked only while the app is open somewhere. Holds that clear by
  themselves are not told, though Review lists them.
- **Checks:** in the PR.
- **Not verified:** the owner's budget, and a push on a real phone.
