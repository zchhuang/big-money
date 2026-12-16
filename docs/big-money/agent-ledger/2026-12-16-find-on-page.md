# 2026-12-16 — Find on the page with ⌘F (claude/find-on-page)

W9.1. The owner asked for Control-F. Only the accounts pages had it; elsewhere
the desktop app did nothing, since Electron has no find bar.

- `components/find/Find.tsx`: ⌘F goes to the page's search field if there is
  one (Accounts, Payees, Rules, Tags, Schedules, Portfolio, and a dialog's own).
  Long lists draw only the rows in view, so finding text there would miss most.
  Elsewhere, or on a second press, the desktop app opens a find bar. A web
  browser keeps its own find (owner's choice of the bar over opening search).
- Not Electron's `findInPage`: it also counts the bar's own text and the
  navigation. Matches are drawn with the CSS highlight API, so the page's
  elements are not changed.
- The accounts header's own ⌘F binding is removed; the shared one replaces it.
- **Checks:** see the pull request.
- **Limits:** text typed in fields is
  not found by the bar. Not tried in a packaged Mac app.
