# 2026-12-16 — Give the account pages layout B's table (claude/accounts-table, W9.1)

- **Task:** fourth of six PRs for Accounts layout B: day headings, columns, the
  folded Expected line and the selection bar.
- **Changes:**
  - `TransactionsTable` keeps its editing code and takes `layout="register"`
    from the account pages. `registerRows` adds headings as rows of the same
    height, so the list still draws by scroll position. The Calendar report
    keeps the plain table.
  - Payment and Deposit are one signed Amount. The two fields are still there
    underneath, one drawn at a time, so saving, rules and Tab work as before.
    A saved column layout with either becomes one with Amount.
  - `SelectedTransactionsButton` is now `SelectionBar`, with the same keys.
  - Sorting moved from the column names into the "…" menu (`SortMenu`).
  - `FiguresOf` asks for the figures once for the totals line and headings.
- **Expected rows** are folded at first; the choice is kept in this browser
  (`accounts.showExpected`). While folded they can't be selected, and folding
  them clears a selection that holds one.
- **Found on the way:** the text of a selected row had the row's own color, so
  the payee vanished. `tableRowBackgroundHighlightText` is now the text color.
- **Messages:** the bar raises the notification inset while it shows, or the
  Undo message covers its last buttons.
- **Checks:** see the PR's Testing section.
- **Gotcha:** keyboard moves skip headings because only the table's own rows
  are given to the navigator; pass it transactions, never `RegisterRow`s.
