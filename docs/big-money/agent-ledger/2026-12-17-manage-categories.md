# 2026-12-17 — One place to edit categories, and names corrected as they are added (claude/priceless-euclid-1feed5)

- **Task:** the owner asked for a place to see, add, edit and delete their
  categories, and for small name edits wherever something is added (W3, W11).
- **Changes:** `components/settings/categories/` lists the owner's categories
  first in Settings, Categories; the standard set stays below, under "Match the
  standard set". Links from Budget's tabs, the category menu in the transaction
  table and Review, and app search. `EditableName` and `NameInput` in
  `components/common/`. No engine change: Budget's mutations and delete dialog.
- **Where a name is filled in, checked one by one:**
  - Changed: a category made from a menu (a "Rename" message), accounts added
    from a bank (beside the result), payments in Found for you (before Accept).
  - Could be edited already: suggested payee names, schedules made or edited in
    the form, account groups, tags, accounts made by hand.
  - Left: rules have no name. An account made under Connections, Accounts
    ("New account") and schedules made in the older discovery window are renamed
    on their own pages.
  - Another task: the suggested categories in Review.
- **Decision:** after a bulk edit, its Undo message covers the "Rename" one until
  it goes; Undo matters more. The name can still be changed in Settings.
- **Checks:** in the PR. Demo data on throwaway servers only.
- **Not verified:** renaming an account added from a real bank, a real iPhone,
  the Mac app.
