# 2026-12-16 — Give the account pages layout B's filters (claude/accounts-filters, W9.1)

- **Task:** fifth of six PRs for Accounts layout B: a row of filter buttons,
  "to review" counts by account, and the "? check" mark.
- **Changes:**
  - `accounts/filters/FilterBar` stands in for the Filter button and the search
    field. Date, Category and Amount are the page's ordinary filter conditions:
    the first of each field shows in its button (`splitConditions`), the rest
    under it. Saved filters, links from app search and the F key are unchanged.
  - Account opens the picked account's own page and carries the other filters
    along in `location.state`.
  - "Needs category" and "To review" are page state, like the search: always
    applied on top of the filters and never part of a saved filter.
  - `TO_REVIEW_FILTER` in loot-core is Review's rule as a query. A test compares
    it with the real queue: change one and the other must follow.
  - `useReviewSummary` reads the queue once for the counts in the account list
    and the suggested categories in the table.
- **Suggested categories** are only shown ("Food ? check"); the transaction has
  no category until someone accepts it in Review.
- **Removed:** `FiltersStack`; only the account pages used it.
- **Checks:** see the PR's Testing section.
- **Gotcha:** a type module under `components/` needs its own line in the
  package's `imports` when its file is `.ts`.
