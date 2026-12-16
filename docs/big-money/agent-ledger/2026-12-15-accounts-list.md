# 2026-12-15 — List accounts by type beside the account pages (claude/accounts-list, W9.1)

- **Task:** second of six PRs for Accounts layout B: the list on the left.
- **Changes:**
  - `components/accounts/list/`: the list, and a layout route around
    `/accounts` and `/accounts/:id` that reads Wealth once for the list and the
    page header. `accountListModel.ts` holds what each view covers.
  - `/accounts/cash` and the other types are views. `Account` is given their
    account IDs, because only Wealth's model knows an account's type;
    `accountFilter` takes a list of IDs.
  - The rows, dragging, renaming and groups are the ones of
    `sidebar/redesign`, which can now show a given figure and a second line.
  - `Page`'s width rule moved to `PageFrame`, so a page without `Page`'s header
    can use it.
- **A change to know about:** the account header shows Wealth's balance, not
  the sum of the rows. Rows dated after today no longer count in it, and an
  account with no known balance says "unknown". Cleared, uncleared, filtered
  and selected totals still add up rows, and so does Reconcile.
- **Speed:** Wealth adds up every row, and doing that while the page asks for
  its own rows cost 120 ms on the way back from Budget with 50,000
  transactions. `useWealth({ isSecondary: true })` keeps the last figures and
  reads them again 400 ms later.
- **Gotcha:** the Account navigation button can go away under a test's press,
  when the page that opens has the list. `openAccountNavigation` tries again.
- **Left out:** the number to review per account (with the filters, PR 5). The
  account navigation panel on other pages keeps its list and its sums of rows,
  so its totals can differ from these by rows dated after today.
- **Checks:** see the PR's Testing section.
