# 2026-12-16 — Give the phone layout B's accounts and filters (claude/accounts-phone, W9.1)

- **Task:** last of six PRs for Accounts layout B: an Accounts and a
  Transactions tab on the phone, with the desktop's figures and filters. Also
  checked the app's Undo messages at phone width.
- **Changes:**
  - `mobile/accounts/AccountPage` is one page for every view (all accounts, a
    type, a side, uncategorized, one account). The three pages for all, on and
    off budget are gone; their addresses still open. The new one is
    `/accounts/all`, because `/accounts` is the list on a phone.
  - `FilterBar`, `FiguresLine`, `ListedFilters`, `DayHeading` and
    `ExpectedHeading` are the desktop's own components with a narrow layout.
    `conditionsFilter`, `accountTitle`, `importFile` and
    `useSuggestedCategories` moved out of `accounts/Account.tsx` so both use
    them.
  - `useAccountFilters` holds the filters. They go into the history entry before
    another page opens, so that Back finds them.
  - `TransactionList` and its rows are also used by the category, uncategorized
    and calendar pages, which get the new rows too.
- **Moved, not dropped:** the account's notes, rename, close, reconcile, running
  balance and hide reconciled are in the menu behind its name; bank sync is
  pulling the list down; cleared and uncleared are under the name.
- **Gotchas:**
  - In a react-aria `ListBox` with drag and drop and no selection, a click that
    the browser reports without a pointer starts a drag, which makes the page
    `inert`. A row's action must be a button inside it, not `onAction`.
  - The list scrolls in its own box under a fixed header; react-aria's
    virtualizer cannot scroll with the page.
- **Checks:** see the PR's Testing section.
