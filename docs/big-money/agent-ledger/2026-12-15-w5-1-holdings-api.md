# 2026-12-15 — Holdings API: day change, money added, one security across brokers (w5-1-holdings-api)

- **Task:** first of five PRs for the Portfolio screens (W5.1), branch
  `claude/w5-1-holdings-api`. The owner chose layout 1, the holdings table
  first. Server and types only.
- **Changes:** route `/portfolio/holdings` and handler
  `portfolio-holdings-get`; `portfolio/{matching,day-change,flows,history}.ts`,
  all pure; `dayChange` and `holdingId` on every holding; `added` on each
  history point; table `portfolio_activity_coverage`. Decision L034, contract
  in FINANCIAL_DATA.md (Day change, Money added, One security at several
  brokers).
- **Checks:** see the PR's Testing section.
- **Limits:** the day after a market holiday has no day change until W8.1's
  calendar. Money added is unknown until a refresh after deploy records the
  dates its activity covers. Subtype rules follow Plaid's list; no real or
  Sandbox broker data was read.
