# 2026-12-18 — Count investment accounts on Wealth (claude/wealth-investments)

W2 (financial model) and W1 (connectors), from the owner's report that net
worth was too low after connecting a brokerage.

## Why

The owner's server log showed the brokerage's accounts joined the budget by
themselves, but the first refresh read no holdings: a default Link only
consents to Investments, and a refresh collected only initialized products,
so they waited for **Add investments**. After that press Portfolio was right,
but Wealth showed every investment account at 0.

The server dates a tracking account's Starting Balance and market-value rows
by the UTC day. Wealth read rows only up to the budget's local today, so in an
American evening those rows were left out. The balance check counts every row,
so it agreed, and Wealth showed 0 instead of unknown.

## Changes

- `shared/wealth/readLedger.ts`: a `big-money:opening:` or
  `big-money:valuation:` row dated the day after today counts as today's.
  A person's own future row still waits.
- `plaid/connector.ts`: a refresh adds Investments the person consented to
  (`consented_products`) at a bank with an investment account, as Add
  investments does, then collects them in the same run. A failure is listed
  as skipped and the rest is still collected. Owner approved the billing
  change on 2026-12-17.
- PLAID.md and FINANCIAL_DATA.md updated.

## Checks

- `server/wealth-ledger.test.ts`: the new case fails on main (totals empty).
- `plaid/connector.test.ts`: the consented case fails without the connector
  change. The case without consent shows no holdings call.
- Demo budget on a test server (5017), Pacific time zone, a brokerage seeded
  with rows dated by UTC day: 0.00 before, its value after.
- Not exercised: a Plaid Sandbox Link end to end (needs Link's sign-in page).
