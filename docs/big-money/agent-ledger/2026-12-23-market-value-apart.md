# 2026-12-23 — Show market value changes apart from transactions (claude/market-value-apart)

- **Task:** the owner does not want portfolio moves listed with payments.
- **Decision:** the valuation rows stay in the ledger, because balances, net
  worth and the bank balance check are built on them. Only their display moved.
- **Changes:** account pages (desktop and phone), their search, counts and
  totals, and Wealth's Recent and Largest changes leave the rows out.
  `ValueChanges` shows them by month on an investment account and on the
  Investments view, with links to Portfolio and to the rows themselves.
- **Why the rows can still be opened:** Review asks people to delete a copy or
  unreconcile a month, so "See each month" lists them as a filter.
- **Running balances** load every row and leave these out only when drawn.
- **Cost:** a list filtered by import ID cannot use the shortcut for unfiltered
  lists. With 40,000 transactions in Node, a page went from 19 to about 140 ms
  and the totals from 42 to about 140 ms, as hiding reconciled rows takes the
  same path.
- **Not changed:** Export, and custom reports that include off-budget accounts.
- **Checks:** see the PR's Testing section.
