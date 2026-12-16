# 2026-12-16 — App search and app links (claude/app-search)

W9.1. The owner asked for an app search that leads to concepts and pages, and
for pages that other programs can open. Owner's choices: links (over a Raycast
extension, a Mac-wide shortcut or a browser extension), and a payee or category
opens its transactions, not where it is edited.

- The command bar (⌘K) is now app search: `components/appSearch/` holds the
  matching (`matchSearch.ts`), the pages and settings with their other words
  (`useSearchDestinations.ts`), and the open state the top bar, the phone's
  More page and links share.
- A settings section takes an `anchor`; `/settings/general#server-backups`
  scrolls to it and focuses it.
- `bigmoney://` links: [APP_LINKS.md](../APP_LINKS.md). They only show pages,
  since any web page can call one.
- The accounts pages start with `location.state.search`, and the two accounts
  routes are keyed by `searchKey`. They read it only when they start, so without
  the key a search made while one is open would do nothing.
- The total was removed from the Accounts row: the demo's 43,108 there is
  41,508 on the accounts pages, which count differently.
- A result or a link opens the page it names, never the view last open there,
  which is what the tabs do (`lastViewOf`).
- "Ask about every bank transaction" is hidden until AI is on or set up; until
  then its result goes to AI suggestions.
- **Checks:** see the pull request. Links were tried in an Electron build
  against a test server: before sign-up, while open, after closing the window,
  and a refused one. A link sent by macOS itself to an installed app was not
  tried, only the registration in the built app's `Info.plist`.
- **Left:** links on Windows and Linux; portfolio-only accounts are not found
  by name. Find (⌘F) is a separate change.
