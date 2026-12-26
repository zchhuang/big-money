# 2026-12-25 — Update value waits for what was paid (claude/house-value-paid)

- **Task:** the daily improvement run of 2026-12-25 (W9.1). Opened again right
  after a save, Update value could show "You paid" empty, and saving then would
  have cleared the purchase price.
- **Cause:** Save wrote the purchase preference without waiting and closed.
  The dialog read that preference once, as it opened, so an older value stayed.
  A failed write was never shown either.
- **Changes:** `UpdateValueModal` waits for the preference before it closes and
  shows its error when the write fails. "You paid" and "Bought on" follow the
  saved purchase until the owner types, as "Worth about" already did, so one
  synced in while the dialog is open is kept. The tests' fake backend can now
  fail a request.
- **Checks:** in the PR.
- **Not looked at:** other callers that set a synced preference and close at
  once; none was seen failing.
