# 2026-12-16 — Range and select all in Review (claude/qol-review-selection)

- **Task:** quality of life, "same selection everywhere", continued in Review.
  Agreed with the categorization session, which owns `components/review`.
- **Changes:** the queue uses the shared `useSelected`, so Shift+click selects
  from the last row, and Cmd/Ctrl+A selects every row. Escape and `x` work as
  before.
- **Decisions:** Cmd/Ctrl+A acts only while the list itself has focus, so a
  split editor's fields keep it. The press handling that keeps the list still
  under a click is unchanged. The key legend is unchanged.
- **Checks:** unit tests for both, and "does not move the list under a press"
  still passes; tried in a browser on demo data.
- **Left:** Payees and the transaction list.
