# 2026-12-23 — Changes by day and by week on Wealth (claude/daily-weekly-wealth)

- **Workstream:** W9.1 (financial overview) and W5.1 (portfolio).
- **Task:** the owner wants daily and weekly changes on Wealth and on the other
  pages that show change over time.

## Changes

- **Market moves by day.** The budget holds a month's market move as one row,
  dated on the month's last read. Taken as it is, "today" would show the whole
  month's move. `/financial/portfolio/overview` now sends `dailyValues` (each
  mapped account's complete values by day, what `trackingRows` works from), and
  `shared/wealth/spreadValuations.ts` tells each row apart by them. Rows in the
  budget do not change, and neither does any sum.
- **When a row cannot be told apart** (an older server, a reconciled or edited
  month, a currency not in hundredths), it stays whole (`wholeMoves`). A period
  shorter than the move that holds only part of it has an unknown change, never
  the month's move on one day; Wealth's notes name the account.
- **Balance sheet:** change today, in the past 7 days and this month in the
  header; a 1W range with a dot a day; the change since the point before in the
  chart's tooltip; Day, Week or Month over the classes, kept per device
  (`wealth.changePeriod`) and shared by the three tabs.
- **What it's made of:** 1W (a bar a day) and 1M (a bar every seven days).
- **What moved it:** Day and Week beside Month (`?period=week&day=2026-12-16`).
- **Portfolio and account value charts:** a 1W range (`VALUE_RANGES`).
- **Assistants:** `net_worth` takes `1W`, as it lists `WEALTH_RANGES`.

## Decisions

- **A week is the seven days up to the day shown,** not a calendar week, so it
  says something on a Monday and needs no first day of the week.
- **A day is the day a value was read,** as in the value history. A broker that
  reports a close overnight moves Wealth the next day; Portfolio's day change
  still names the trading day.

## Left out

- The holding page and its price charts: another branch adds their ranges.
- Budget pages and an account's market value strip stay monthly.

## Checks

See the pull request's Testing section.
