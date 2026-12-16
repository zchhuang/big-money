# 2026-12-15 — Fewer tabs and a "…" menu (claude/nav-overflow, W9.1)

- **Task:** the owner wants fewer tabs, with less important pages in a "…" menu.
- **Changes:**
  - Accounts, Portfolio, Alerts and Settings are menu items like the others, so
    Settings can move every page. The default tabs are one list, `DEFAULT_TABS`
    in `sidebar/sidebarMenu.ts`.
  - `navigation/MoreMenu.tsx` holds every page that is not a tab, and tabs with
    no room (`useFittingTabs.ts`).
  - Counts: overdue payments are new in the navigation, beside found payments
    and unread alerts. "…" and the phone's More add up what is behind them.
  - The command bar also reaches Portfolio and Alerts now.
- **Cost:** the navigation is on every page, so its overdue count reads only the
  schedules whose waiting date has passed, and their payments (`overdueQueries`),
  once for every copy. Reading every payment cost 0.6-0.9 s at the first view
  with 60 schedules and 8,244 payments.
- **Saved menus:** one saved before this that nobody had changed gets the new
  default. A changed one keeps its choices; Accounts and Portfolio follow its
  tabs, and Alerts and Settings, which had no choice before, go in "…".
- **Moved address:** Schedules is always `/schedules`; `/settings/schedules`
  redirects to it.
- **Checks:** see the PR's Testing section.
- **Gotcha:** e2e runs with many workers can hit the test server's sign-in
  limit ("Too many attempts"); use `--workers 2` on a laptop.
