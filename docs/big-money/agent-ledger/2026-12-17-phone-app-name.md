# 2026-12-17 — The phone icon is named Big Money (claude/phone-app-name)

- **Task:** adding the app to an iPhone's Home Screen could suggest
  `@actual-app/web`.
- **Cause:** the PWA plugin wrote a second manifest, named after the package,
  beside `public/site.webmanifest`.
- **Changes:** the plugin writes none; the page also gives iOS the name.
- **Checks:** in the PR.
- **Not verified:** on a real iPhone.
