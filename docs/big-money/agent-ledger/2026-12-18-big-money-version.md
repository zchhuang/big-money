# 2026-12-18 — Big Money's own version line, 1.10.0 (claude/kind-colden-ee8ae3)

**Task:** the owner asked for Big Money's own versioning instead of Actual's,
starting at 1.10 and iterating from there. No workstream.

## Changes

- Root and all 7 package `package.json` files: 26.11.0 (root 0.0.1) → 1.10.0.
  The iPhone app's `MARKETING_VERSION` 1.0 → 1.10.0. Workspace names
  (`@actual-app/*`) and third-party versions are unchanged; the fork publishes
  nothing to npm.
- `packages/desktop-client/src/util/versions.ts`: `ACTUAL_BASE_VERSION`
  (26.11.0) and `isNewerRelease`. The update check already asked
  `zchhuang/big-money` releases (there are none yet, so it says "up to date");
  it now also refuses to call a 26.x-or-later release newer, since the fork's
  repo carries Actual's `v26.*` tags, and ignores malformed tags.
- Settings → About: a "Based on — Actual Budget v26.11.0" row.
- `bin/bump-version.mts` (`yarn version:bump [minor|patch|x.y.z]`) sets every
  version above in one step; tests in `bin/__tests__/bump-version.test.ts`.
- `bin/big-money-server/cli.mts`: `status` prints `Version: 1.10.0 (<commit>)`
  from the running release's `package.json`. Deploys stay by commit.
- `electron-pr.yml`: the Flathub metainfo check uses the package version
  instead of Actual's year.month nightly scheme.
- Docs: new `docs/big-money/RELEASES.md` (scheme: minor per release, patch for
  fixes to the last one, major only when the owner says; tag `vX.Y.Z` and
  publish a GitHub release); AGENTS.md intro and table.

## Left alone

- Actual's release tooling (`get-next-package-version.ts`,
  `release-notes.yml`'s `release`-branch cut): Actual's scheme, unused by Big
  Money's flow; RELEASES.md says so.
- Help-menu and in-app doc links to actualbudget.org: docs links, not version
  checks.
- The real `~/BigMoney` install: read only. It reaches 1.10.0 with the next
  deploy.

## Checks

See the PR's Testing section for commands and results.
