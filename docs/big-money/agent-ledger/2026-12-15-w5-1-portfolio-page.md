# 2026-12-15 — Portfolio page with every holding (w5-1-portfolio-page)

- **Task:** second of five PRs for the Portfolio screens (W5.1), branch
  `claude/w5-1-portfolio-page`, on top of the holdings API (#124). The owner
  chose layout 1, the holdings table first.
- **Changes:** `/portfolio` rebuilt in `components/portfolio/` on
  `portfolio-holdings-get`: summary, value against money put in, accounts, and
  one table of every holding (a two-line list on a phone). The rules are in two
  pure files, `holdingRows.ts` and `valueSplit.ts`. `PortfolioAccountsTable` is
  gone. The dev fixture route loads a new invented investor
  (`sync-server` `portfolio/demo.ts`); the server tests keep
  `fixtureBrokerageBatch`. DESIGN.md section 5 has the page.
- **Checks:** see the PR's Testing section.
- **Limits:** no sector, because no source sends one. A holding whose brokers
  send different prices shows "varies".
- **After #124's review:** the page goes by each price's trading day
  (`pricedOn`), so a price dated again on Saturday does not push out Friday's
  changes. The split runs between the first and last checkpoint that can be compared
  (`addedSince`), and the dates beside it say which days those are.
  `Tooltip` clears its timers when it is removed; they failed CI at random.
- **Split shown in two parts (same day, server):** a split's new price a day
  before its shares read as a loss of half. A price that moves by a common split
  ratio now leaves that day's change unknown, and the day is no checkpoint for
  money added (`portfolio/split-size.ts`). The random test found the mirror case,
  the new share count before the new price, which gave a wrong market figure; the
  same rule covers it. 32,000 random histories with both cases: no wrong figure.
- **Recheck (same day):** the notes under the table count what each total really
  leaves out, so a holding with a cost and no price is missing from Gain only,
  and short holdings are named as short. Cost is the broker's own figure, moved
  here from #127. A split-sized price says so (`isSplitSuspected`) and marks the
  value. An account never read is "unknown", not "—".
- **Screens review (same day):** an average cost under one currency unit keeps
  four significant digits. A day change adds up one day only; crypto priced on a
  weekend is counted apart ("2 priced later"). The value is marked partial when
  an account was never read. Cash-only figures are "—". Prices in another
  currency name it. `PrivacyFilter` has `isOnPhones`, used by these pages
  through `portfolio/Private.tsx`; other phone pages are unchanged.
