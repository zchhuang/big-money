# 2026-12-15 — Keep each account's balance per day (balance-history)

- **Task:** groundwork for the wealth home (W9.1; owner chose prototype A,
  "Balance sheet", on 2026-12-15). Branch `claude/balance-history`. Server only.
- **Why now:** loan and card balances were overwritten on every refresh, so
  their past could not be charted, and it cannot be fetched later.
- **Changes:** `financial_balance_history`, one sealed balance per account,
  source and day, written with the latest balance in `service.ts`
  `saveBalance`; `balanceHistory()` reads one balance per account and day.
  Decision L030, contract in FINANCIAL_DATA.md (Balance history).
- **Checked first:** holding snapshots already keep investment history, so
  investments are not recorded again.
- **Checks:** see the PR's Testing section.
- **Limits:** starts empty at the first refresh after deploy. No HTTP route yet;
  it ships with the screen that calls it. An account linked again starts a new
  history, not joined to the old one. Not run against a live Plaid Item.
