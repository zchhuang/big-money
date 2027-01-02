# Changelog

Big Money's releases, newest first. `yarn version:bump` writes each entry from
the notes in `upcoming-release-notes/`; see docs/big-money/RELEASES.md.

## 1.17.0 (2027-01-01)

### Enhancements

- Try Big Money with a temporary budget and sample investments without connecting a bank. ([#251](https://github.com/zchhuang/big-money/pull/251))

### Bugfixes

- Say on Wealth when a month has no budget yet, instead of that every category is within its balance ([#252](https://github.com/zchhuang/big-money/pull/252))

### Maintenance

- Bring the shared agent workflows and repository checks to Codex. ([#250](https://github.com/zchhuang/big-money/pull/250))
- Require an independent review of each new PR revision before an authorized agent merge. ([#250](https://github.com/zchhuang/big-money/pull/250))

## 1.16.0 (2026-12-31)

### Features

- Get an alert when bank sync holds a change back until you review it. ([#249](https://github.com/zchhuang/big-money/pull/249))

## 1.15.3 (2026-12-30)

### Bugfixes

- The Portfolio chart says when a range such as YTD has no new value yet, instead of leaving a blank space ([#248](https://github.com/zchhuang/big-money/pull/248))

## 1.15.2 (2026-12-29)

### Bugfixes

- Budget Check no longer calls budgets fine in a month that has no budget yet, and offers to fill the month instead ([#247](https://github.com/zchhuang/big-money/pull/247))

## 1.15.1 (2026-12-28)

### Enhancements

- Wealth marks each type of account whose change leaves out the time before a newer account was added ([#246](https://github.com/zchhuang/big-money/pull/246))

## 1.15.0 (2026-12-27)

### Enhancements

- Get an alert when an account looks too low for a bill due in the next 3 days, or when a bill is overdue. ([#245](https://github.com/zchhuang/big-money/pull/245))

## 1.14.2 (2026-12-26)

### Bugfixes

- Stop Budget Check from suggesting more for rising spending that its budget still covers. ([#244](https://github.com/zchhuang/big-money/pull/244))

## 1.14.1 (2026-12-25)

### Bugfixes

- Keep what you paid for a house when you open Update value again right after saving it. ([#243](https://github.com/zchhuang/big-money/pull/243))

## 1.14.0 (2026-12-25)

### Enhancements

- See on Wealth when a change, such as the past year's, counts newer accounts only from the day you added them. ([#241](https://github.com/zchhuang/big-money/pull/241))

### Bugfixes

- Stop Budget Check from suggesting 0 for trips, quarterly bills and money you are saving up. ([#239](https://github.com/zchhuang/big-money/pull/239))

## 1.13.0 (2026-12-24)

### Features

- Add a trade log: note the orders you place at Fidelity, with the price, how long each is good for, and why you placed it, then plan new ones from a watchlist or a stock's page ([#238](https://github.com/zchhuang/big-money/pull/238))
- Add watchlists: keep tickers you follow in named lists with their price, day change, distance to your target price, whether you hold them, and your note ([#236](https://github.com/zchhuang/big-money/pull/236))

### Enhancements

- See how your whole portfolio, or one investment account, moved during the day with a 1D view on its value chart. ([#235](https://github.com/zchhuang/big-money/pull/235))

### Bugfixes

- Show a holding's latest closing price, value and day change when the broker sends an older price, and zoom the 1D and 5D price charts to the day's moves ([#237](https://github.com/zchhuang/big-money/pull/237))

## 1.12.0 (2026-12-23)

### Features

- Look up any US stock, ETF or mutual fund from the Portfolio page or app search, held or not, and open its own page with its price, day change, chart and year in figures. Price charts of stocks and ETFs gain 1D and 5D, drawn during the day where your Tiingo plan includes it. ([#234](https://github.com/zchhuang/big-money/pull/234))

### Enhancements

- See what changed today and over the past 7 days on Wealth, step through the changes a day or a week at a time, and show the net worth and portfolio charts over one week with a new 1W range. ([#233](https://github.com/zchhuang/big-money/pull/233))

### Maintenance

- Show the app's main pages in the README, with invented data. ([#232](https://github.com/zchhuang/big-money/pull/232))
- Give every deploy its own version and a changelog entry: `yarn version:bump` writes CHANGELOG.md, takes `major` for big changes, and the server's `deploy` refuses a version that did not move up. ([#222](https://github.com/zchhuang/big-money/pull/222))

## 1.11.0 (2026-12-23)

### Features

- A new Check tab under Budget lists the budgets that don't match how you spend (over most months, rising, mostly unused or lumpy) and suggests a budget for each, which you can set one at a time or all at once. ([#219](https://github.com/zchhuang/big-money/pull/219))
- Budget's Table now shows each category across the months before: what it spent each month, the months it went over, a usual month and whether it is rising, with filters for the categories that need a look. The old table is still there as the classic table. ([#218](https://github.com/zchhuang/big-money/pull/218))
- Show average and total cost for holdings whose broker sends a cost with extra decimals, and draw a holding's price from market data over 1M to Max, with total return, your buys and sales, and your average cost, and its value back as far as your trades go. ([#228](https://github.com/zchhuang/big-money/pull/228))
- Drag account types on Accounts, and accounts, holdings and their groups on Portfolio, into the order you want ([#230](https://github.com/zchhuang/big-money/pull/230))
- Add a Market data setting for a free Tiingo key, so the server can look up US stock, ETF and mutual fund prices and keep their daily history ([#221](https://github.com/zchhuang/big-money/pull/221))
- Fetch the price history of every stock and fund you hold as soon as a Tiingo key is saved, and look up any stored ticker's prices, returns and largest fall from the command line or from Claude ([#223](https://github.com/zchhuang/big-money/pull/223))
- Needs you now points out a new payment that looks like a one-off or money moved to your investments, so you can move it outside the month, call it usual or expect it every year. "Fill the month" also remembers which unusual purchases you count. ([#227](https://github.com/zchhuang/big-money/pull/227))
- Set up a month's budget from a year of spending: sort large payments into usual, yearly, one-off or moved, check each amount, and write it all in one step you can undo. ([#213](https://github.com/zchhuang/big-money/pull/213))
- Keep one-offs and money moved to investments out of the month: the Budget page and budget alerts no longer count them, and a new "One-offs this year" page adds them up by category and month. ([#212](https://github.com/zchhuang/big-money/pull/212))

### Enhancements

- Give Big Money its own app icon, an oversized gold dollar sign, in the browser, on the Mac, on Windows, and on iPhone and Android. ([#201](https://github.com/zchhuang/big-money/pull/201))
- Work out a holding's total cost from its trades when the brokerage does not send one, and say why when it cannot ([#226](https://github.com/zchhuang/big-money/pull/226))
- Turn privacy mode on and off from the eye at the top right of the phone's main pages, and hide amounts on every phone screen while it is on ([#205](https://github.com/zchhuang/big-money/pull/205))
- Show changes in an investment account's market value in their own strip instead of among transactions ([#229](https://github.com/zchhuang/big-money/pull/229))
- Portfolio shows each holding's day change in more cases, says why when it can't, lists the prices behind it, and can sort holdings by the biggest move ([#207](https://github.com/zchhuang/big-money/pull/207))
- Review now sits beside your account's transactions, Accept works in every account, and Cmd+Z undoes review choices like any other change ([#206](https://github.com/zchhuang/big-money/pull/206))
- Suggested budgets leave out money moved to off-budget accounts such as a brokerage, and can now take into account how you sorted large payments. ([#211](https://github.com/zchhuang/big-money/pull/211))

### Bugfixes

- Fix portfolio charts that showed false drops, wrong days and empty charts, and add a price chart to each holding's page ([#220](https://github.com/zchhuang/big-money/pull/220))

### Maintenance

- Add a brain vault of engineering principles and lessons for agents, the `/deep-mode` workflow and its playbooks, and brain hooks, adapted from Lauren Tan's pstack and brainmaxxing ([#214](https://github.com/zchhuang/big-money/pull/214))
- Set up Noodle to run agent work from a todos.md backlog in supervised mode, with schedule, execute, quality, oops and todo skills adapted from Lauren Tan's noodle ([#217](https://github.com/zchhuang/big-money/pull/217))
- Add agent skills for understanding code (how, why, teach, recall), writing (unslop, technical writing), fanning work out (swarm, architect, figure it out), catching up, planning, and personal working modes, adapted from Lauren Tan's pstack and brainmaxxing ([#216](https://github.com/zchhuang/big-money/pull/216))
- Add agent skills for proof-backed review (interrogate, blast radius, arena), app and formal verification generators, benchmarks, comment cleanup and decision logs, adapted from Lauren Tan's pstack ([#215](https://github.com/zchhuang/big-money/pull/215))
- Remove Actual's documentation site, the Android app and old pull request screenshots from the repository ([#224](https://github.com/zchhuang/big-money/pull/224))
- Point agent demo-data instructions at the test server and correct stale agent guidance ([#208](https://github.com/zchhuang/big-money/pull/208))
- Remove Actual's old bank-sync providers (GoCardless, SimpleFIN, Pluggy.ai, Enable Banking and Akahu); Plaid stays the way to connect accounts ([#225](https://github.com/zchhuang/big-money/pull/225))
- Lay the groundwork for setting up a budget from a year of spending, with one-off purchases kept apart. ([#209](https://github.com/zchhuang/big-money/pull/209))
- Save budget setup in one step that a single Undo takes back, keeping past one-offs where they are unless you choose to move them. ([#210](https://github.com/zchhuang/big-money/pull/210))
