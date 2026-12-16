# 2026-12-15 — Hide Reports until a new design is picked (hide-reports)

- **Task:** W9.1. Branch `claude/hide-reports`, stacked on
  `claude/w4-schedule-row-date`. Owner's decision: Reports is not helpful as it
  is, so take it out of the app for now.
- **Changes:** one constant, `components/reports/areReportsShown.ts`, takes
  Reports out of the top bar, the phone More page, the menu and start page
  settings, the command bar, the desktop app's ⌘2, the tour's wording and the
  experimental report switches. `public/site.webmanifest` is static, so its
  Reports shortcut was removed by hand; a test ties it to the constant.
- **Kept:** the pages, dashboards, custom reports and `/reports` itself. A saved
  menu order keeps Reports where it was, through later menu changes. A start
  page saved as Reports opens Wealth and comes back with Reports.
- **Tests:** `reportsHidden.test.tsx` checks each menu and fails when the
  constant is true. Browser tests open Reports by address.
- **Checks:** see the PR's Testing section.
- **To bring it back:** set the constant to true, restore the manifest shortcut,
  delete `reportsHidden.test.tsx`, and redo the reference screenshots.
