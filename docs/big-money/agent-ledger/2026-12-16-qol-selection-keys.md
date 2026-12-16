# 2026-12-16 — The same selection keys in every list (claude/qol-selection-keys)

- **Task:** quality of life, first of the five themes the owner picked from a
  survey of every screen: selection should work the same in all lists.
- **Change:** `useSelectionKeys` (desktop-client `hooks/`) gives a list that
  uses `useSelected` two keys: Cmd/Ctrl+A selects all the rows shown, and
  Escape clears. Used by Rules (page and dialog), Tags and Find schedules,
  which already had shift-click. `select-none` now also forgets where a range
  starts, so a shift-click after clearing no longer selects from the old row.
- **Decisions:** Cmd/Ctrl+A always selects all; the header checkbox stays a
  toggle. In a dialog Escape still closes the dialog. Whether a dialog is in
  front comes from the modal stack, because the hotkey scope "app" stays
  active behind one.
- **Checks:** unit tests for both keys, typing, and a dialog in front; a
  browser test on Rules; tried in the app on demo data.
- **Left:** Payees, Review and the transaction table take the same hook once
  their owners' open work has merged. In Rules, only the rows loaded so far
  are selected, as with the header checkbox.
