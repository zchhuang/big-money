# 2026-12-16 — Right-click acts on the payee under it (claude/payees-right-click-row)

- **Task:** a fault found in the quality-of-life survey. With some payees
  ticked, the right-click menu of any other payee deleted, favorited or
  switched learning for the ticked ones, not the one clicked.
- **Change:** `PayeeTableRow` uses the ticked payees only when the menu opens
  on one of them, as `TagRow` does. Agreed with the aliases session, which
  owns `components/payees`.
- **Checks:** a browser test for both cases; it fails without the fix.
- **Left:** deleting payees still shows no Undo message; that follows the
  visible-undo change.
