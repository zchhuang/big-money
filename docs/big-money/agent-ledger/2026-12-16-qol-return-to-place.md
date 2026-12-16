# 2026-12-16 — Come back to where you were (claude/qol-return-to-place)

- **Task:** quality of life, third of the five themes the owner picked.
- **Changes:** the top bar's Budget and Wealth links reopen the view last used
  there (`util/lastViews.ts`, noted by `ViewTabs`). Schedules keeps its search
  and filters, and Rules and Tags their search (`hooks/useSessionState.ts`).
- **Decisions:** kept until the app reloads, and per budget for searches, so a
  fresh start is always clean. Only the top bar's links use the last view:
  links that name a view still open it, and pressing a page's link while on
  that page goes to its first view. The rules dialog of a payee keeps nothing.
- **Checks:** unit tests for the hook; browser tests for the views and for the
  Rules search; Schedules and Tags tried on demo data.
- **Left:** Payees, and the transaction list's scroll position, in files other
  sessions own now. The phone's tabs still open the first view.
