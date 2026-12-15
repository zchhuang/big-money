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
- **Review fixes (same day):** a split read as a crash when dated on the
  earlier close's day, dated late, not reported yet, or reported by another
  broker; a deposit made after the last activity read, or on an account's first
  day, read as a gain; two bonds with one ticker shared a holding ID. All are
  unknown or apart now. `portfolio_activity_coverage` gained `read_at` (the
  migration had not shipped). Added `portfolio/trading-days.ts` (NYSE
  holidays); a price dated again on a weekend keeps Friday's change.
- **Activity after changed holdings:** a refresh reads activity in the same job
  when the holdings changed, not only once a day (`plaid/holdings-change.ts`),
  so a new close has its day change when the job ends. A failed read stays due
  (`isBehindHoldings` on the stored window). No added cost: Plaid bills
  Investments Transactions by the month for each Item.
- **Second review (same day):** one refused record hid every figure of its
  connection; now only its own days (`refused_on` replaced the count, in the
  unshipped migration). Plaid amounts with extra decimals are rounded to the
  cent, not refused. A split or deposit the broker shows but has not posted
  made figures unknown instead of a loss or a gain
  (`portfolio/explanation.ts`); records up to four days early or late still
  match.
- **Third review (same day):** the four-day matching was replaced, not patched.
  It gave a wrong number for a buy whose cash settled a day later, used one
  record for two changes, and read an uninvested deposit as a loss where no
  cash is listed. `portfolio/checkpoints.ts` (was `explanation.ts`) now compares
  two reads with all the records between them; points gained `addedSince`.
  `random-histories.test.ts` plays seeded account histories. 32,000 of them gave
  no wrong figure in a one-off run; the suite plays 2,000. Days covered: 100%
  with complete records, 94% when some settle late, 66% when some are late or
  lost, 9% where cash is never listed and not all invested.
- **Limits:** a lost record and a waiting one of exactly the same size cannot be
  told apart, so the simulator leaves those out. Money added is unknown until a refresh after deploy records the
  dates its activity covers. Subtype rules follow Plaid's list; no real or
  Sandbox broker data was read.
