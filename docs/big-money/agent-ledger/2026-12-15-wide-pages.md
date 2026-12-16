# 2026-12-15 — Use the width of a wide window (claude/wide-pages, W9.1)

- **Task:** the owner found Wealth, Budget, Portfolio and Review bad in full
  screen, on 2560px and 3440px displays. Pages stopped at 1100-1400px and were
  pinned left.
- **Changes:** `Page` has a `width` (`columns`, `lists` or `reading`), and
  `useWideLayout` the three sizes. Each page's own `maxWidth` is gone. What each
  page does with the room is in DESIGN.md, Wide Windows.
- **Decided here, not by the owner:** the 2560px cap, opening at 1800px and
  2300px, and Review staying one column.
- **Left out:** the Budget table still fills the window, so on a display wider
  than 2560px its title sits further left than Over time's. Alerts,
  Notifications and Settings are still pinned left.
- **Checks:** see the PR's Testing section.
