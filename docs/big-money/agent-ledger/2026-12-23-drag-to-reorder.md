# 2026-12-23 — Drag to reorder on Accounts and Portfolio (claude/drag-to-reorder)

- **Workstream:** W9.1 (Accounts) and W5.1 (Portfolio). Branch
  `claude/drag-to-reorder`, from main `78b9115`.

## Changes

- **Accounts** already moved within their type by dragging, but nothing showed
  it. Rows and groups now show a grip (`DragHandle`) under the pointer. A type
  (Cash, Loans, …) moves by the grip on its heading. The phone list shows the
  types in the same order.
- **Portfolio:** accounts in the panel, holdings, and the types or accounts the
  table is grouped by move by a grip. Moving a holding puts the table in "My
  order", which is then the page's first sort; headings still sort for the
  visit. On a phone holdings move while sorted by "My order".
- **Storage:** four synced preferences (`accounts-type-order`,
  `portfolio-account-order`, `portfolio-holding-order`,
  `portfolio-kind-order`), each a JSON array of ids. They sync, and undo and
  redo take them back. An id that is gone keeps its place; a new thing comes
  last. Dragging while a filter hides rows leaves the hidden ones in place.
- **`components/reorder/`:** a small pointer and arrow-key drag of its own, not
  react-aria's, because the holdings are a plain table with sticky names and
  react-aria's drag needs its own grid and list roles.

## Checks

See the pull request's Testing section. The "lists accounts by type" snapshots were
regenerated in the Playwright docker image: the test leaves the pointer on the
Cash heading, which now shows its grip.

## Left out

- An account does not move to another type by dragging: its type comes from the
  bank or from "Goes under" on Wealth.
- Wealth's balance sheet keeps its own order.
- On a phone, types and holding groups cannot be dragged; they follow the
  computer's order.
- In a Safari without `overflow-clip-margin` the grips of the holdings table do
  not show (untested); the Mac app is Chromium.
