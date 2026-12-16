# 2026-12-16 — Keep the first click in Review, and say what came of it (w11-categorize-row-result)

- **Task:** the owner pressed Categorize and saw nothing happen. W11, on
  `claude/w11-categorize-row-result`.
- **Cause:** reproduced on the demo budget. A press on a button in a row gave
  the list focus, which put the keyboard cursor on the first row and scrolled
  to it between pointer down and up, so the click was lost. It hit the first
  press on any row button (Accept and Split too) while the list had no cursor
  and the first row was off screen.
- **Changes:** focus on a row's button no longer moves the cursor; a pointer
  puts it on its own row and never scrolls the list. The keyboard still does.
  A row that Categorize leaves uncategorized now says why under its payee, as
  the only message was above the list and often off screen.
- **Checks:** in the PR.
- **Limits:** the server does not say why it skips a row, so transfers, people
  and unrecognized businesses share one line.
