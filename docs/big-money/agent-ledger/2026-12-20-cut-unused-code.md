# 2026-12-20 — Cut unused code from Actual (ai/cut-unused-code)

- **Task:** the owner asked what unused code could be cut and chose, on
  2026-12-20, to remove Actual's docs site, old PR screenshots, the Android app
  and leftovers from upstream. Actual's old bank-sync providers are removed in
  a separate PR.
- **Removed:**
  - `packages/docs` (Actual's Docusaurus site, edit links to upstream), its
    `start:docs`/`build:docs`/`deploy:docs` scripts, the docs spelling workflow
    and its action, the docs issue template, the `writing-actual-docs` skill,
    and the `packages/docs` entries in `knip.json`, `tsconfig.json`,
    `.oxlintrc.json` and the E2E and Electron path filters. README now points
    to actualbudget.org for the inherited engine.
  - `docs/pr-evidence/*` (120 MB, 106 folders). PR bodies link at a fixed
    commit, so their images keep working; `docs/pr-evidence/README.md` says how
    to read an old folder from commit `0bd05f4ee`. New PRs still add folders.
  - `packages/mobile-client/android`, the Android scripts and
    `@capacitor/android`, the Android-only dev settings in
    `capacitor.config.ts`, and the Android icons in
    `bin/generate-brand-assets.mjs` (DESIGN.md updated). iPhone is unchanged.
  - `CODEOWNERS` (listed Actual's maintainers), `CONTRIBUTING.md` (pointed to
    actualbudget.org) and the `review-actual-pr` skill.
- **Left alone:** Actual's release-notes generator
  (`packages/ci-actions/bin/release-notes-generate.mjs`, the news-feed
  generator and the `release` branch job) still names `packages/docs/blog`.
  It only runs on a push to a `release` branch, which this repository does not
  use; it belongs with the versioning work in PR #222, so it was not touched.
- **Checks:** see the PR's Testing section.
