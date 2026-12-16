# 2026-12-16 — Add up what an account page lists (claude/accounts-figures, W9.1)

- **Task:** third of six PRs for Accounts layout B: out, in and day totals.
- **Changes:**
  - `server/transactions/figures.ts` in loot-core answers
    `transactions-figures`: one query that adds up, per day, everything a set
    of filters matches. PR 4's day headings read the same answer.
  - `useTransactionFigures` asks for it and follows edits and syncs. The line
    is `FiguresLine`; the filtered balance now comes from it too.
  - Wealth keeps the accounts it built last while its readings are the same.
- **What counts where:** every amount is in exactly one of out, in, transfers,
  starting balances and value changes. A transfer needs its other side to
  exist: a loan payment with no loan account is money out. A payment the bank
  reported on both sides but nobody linked still counts as out and in.
- **Splits:** a split counts by its parts. If a filter matches the split itself
  and no part, such as its whole amount, all parts count; before, the filtered
  balance was 0.00 there. If only some parts match, only those count.
- **Hidden reconciled rows** are left out of the figures, whether or not
  running balances are shown.
- **Checks:** see the PR's Testing section.
- **Gotcha:** `localeCompare` on tens of thousands of dates is slow enough to
  feel. Dates as text compare with `<`.
