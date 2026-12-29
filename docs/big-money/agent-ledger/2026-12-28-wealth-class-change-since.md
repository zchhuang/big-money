# 2026-12-28 — Wealth marks each class's change too (claude/wealth-marks-newer-accounts)

- **Task:** the daily improvement run of 2026-12-28 (W9.1). It finishes the
  limit left by 2026-12-24-wealth-change-since: the header said when a change
  counts an account only from the day it was added, but the balance sheet's
  classes and the strip on "What it's made of" showed the same change unmarked.
- **Changes:** `summarizeClasses` returns each class's `joins`. `BalanceSheet`
  puts "*" after such a change, explained by the page's existing note.
  `CompositionContent` marks net worth and the classes, with a note of its own.
  `joinsNote.ts` holds the note's text for both. The figures are unchanged.
- **Decision:** the mark on "What it's made of" is "†", because "*" there already
  means a balance that is not that month's. DESIGN.md, Wealth (home).
- **Not changed:** "What moved it" already shows such an account's start as
  "First counted", with a note that it is not a gain.
- **Also looked at:** 29 pages of 1.15.0 on an invented household, desktop and
  phone: no console or page errors but a 404 for a ticker the fixture lacks.
- **Checks:** in the PR.
- **Not verified:** the owner's accounts.
