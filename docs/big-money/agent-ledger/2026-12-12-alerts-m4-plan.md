# 2026-12-12 — W10 milestone 4 planned (`claude/alerts-m4-plan`)

- **Scope/branch:** `claude/alerts-m4-plan`, docs only. This plans W10 M4
  (large transactions, low balances, daily summary, settings) at the
  coordinator's request after M1 (#83) and M2 (#88) landed. No code.
- **Changes:**
  - `plans/alerts.md` M4 now lists what the code has today, seven
    decisions, the three types with their rules, the settings storage and
    routes, and four PRs (M4.1–M4.4), each with acceptance tests.
  - The ROADMAP W10 progress line is updated.
- **Findings behind the plan** (read from the code on main 2bb0cf001):
  - Canonical transactions have no first-seen time outside the sealed
    payload, and reads sort by a random id.
  - Transfer matches can arrive days after the charge.
  - Only the current balance is stored, not the available balance.
  - The server has no timezone for a person.
  - The plan answers these with an unsealed, insert-only `first_seen_at`
    on `financial_transactions` (a W2 change, to be confirmed), a 3-day
    date window so loaded history never alerts, resolving on a later
    transfer match, and a per-person timezone setting.
- **Checks:** docs only. `yarn lint:fix` was run for formatting.
- **Remaining:** the coordinator's review of the plan, especially decision 2
  (the `first_seen_at` column) and decision 6 (profile versus person
  settings). M3 still waits on the owner's Bark decision.
