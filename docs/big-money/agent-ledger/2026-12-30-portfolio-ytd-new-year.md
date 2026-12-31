# 2026-12-30 — The Portfolio chart says when a range has nothing new (claude/portfolio-ytd-new-year)

- **Task:** the daily improvement run of 2026-12-30. On January 1, "YTD" on the
  Portfolio chart has no value after its first day, so `ValueChart` drew nothing
  and left a blank space over a key naming two lines. "1W" did the same once the
  last read was more than a week old.
- **Changes:** `ValueHistory` says "No new value after Jan 1, 2027 yet. A longer
  range shows what came before." in place of the chart and its key.
- **Not changed:** a security's own YTD counts back from its last close, so on
  January 1 it still shows the year that ended, with its dates.
- **How it was found:** app and server both run with `faketime -f '+37h'`, 29
  pages, desktop and phone. Nothing else was wrong on that day.
- **Checks:** in the PR.
- **Not verified:** the owner's accounts.
