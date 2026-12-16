# 2026-12-16 — Cmd+1 to Cmd+5 open the tabs (claude/qol-page-keys)

- **Task:** quality of life, last of the five themes the owner picked. Agreed
  with the search session, which owns the keyboard shortcuts.
- **Changes:** in the Mac app Cmd+1 to Cmd+5 open the top bar's first five
  tabs: Wealth, Budget, Accounts, Portfolio and Review unless moved in
  Settings. Before, Cmd+1 was Budget, Cmd+2 nothing and Cmd+3 Accounts. The
  shortcuts dialog lists them there.
- **Decisions:** the numbers follow the person's own tab order. They reopen the
  view last used, as the tabs do. Browsers keep these keys for their own tabs,
  so the web app neither handles nor lists them.
- **Checks:** unit tests; tried in Chromium on demo data with the Mac-app limit
  lifted for the test. The packaged Mac app was not run.
- **Left:** nothing.
