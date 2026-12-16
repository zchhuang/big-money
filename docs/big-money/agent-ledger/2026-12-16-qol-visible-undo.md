# 2026-12-16 — Undo that shows and works the first time (claude/qol-visible-undo)

- **Task:** quality of life, second of the five themes the owner picked. The
  survey found that undo was silent on computers and looked broken twice.
- **Changes:**
  - `useUndo` no longer hides its message at desktop width. Deleting rules,
    tags, categories and category groups, bulk transaction edits, deletes and
    duplicates, and completing, skipping or posting a schedule now say so too.
  - One offer to undo shows at a time, and it goes once anything is undone or
    redone: undo always takes the latest change, so an older offer would lie.
  - `SheetCell` saves a figure once. Enter saved it, leaving the cell saved it
    again, and so did leaving the next cell untouched; each was an undo step
    that changed nothing on screen.
  - Rules reloads after an undo. A deleted rule used to stay missing.
- **Decision:** typing one budget amount shows no message on a computer, where
  it would appear after every cell. Phones keep it.
- **Checks:** unit tests for the single offer; browser tests for one-press
  undo in the Budget table (failed without the fix) and for a deleted rule;
  tried on demo data in Rules, Tags, Schedules, transactions and Budget.
- **Left:** Payees and merging transactions, in files other sessions own now.
  The button undoes the latest change, which within its ten seconds could be
  a later one that shows no message.
