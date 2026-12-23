# Big Money releases and versions

Big Money has its own version line, separate from Actual Budget's. It started
at **1.10.0** on 2026-12-18. The fork itself is based on Actual **v26.11.0**
(tag `big-money-base-v26.11.0`); Settings → About shows both.

## The scheme

`MAJOR.MINOR.PATCH`, counted by Big Money alone:

| Change                                  | Bump  | Example         |
| --------------------------------------- | ----- | --------------- |
| A release: a set of merged work on main | minor | 1.10.0 → 1.11.0 |
| A fix to the last release only          | patch | 1.11.0 → 1.11.1 |
| A change the owner calls a new era      | major | 1.x → 2.0.0     |

Minor numbers keep counting past 9 (1.9 → 1.10 → 1.11). The major number
changes only when the owner says so.

## Cutting a release

1. On a branch from `main`, run `yarn version:bump` (or `yarn version:bump
   patch`). It sets the same version in the root and every package
   `package.json` and the iPhone app's `MARKETING_VERSION`, and nothing else.
2. Add an entry for the version at the top of [CHANGELOG.md](../../CHANGELOG.md),
   from the notes added to `upcoming-release-notes/` since the last release.
   Add both to a PR, `[AI] Release 1.11.0`, and merge it.
3. Tag the merge commit `v1.11.0` and publish a GitHub release from that tag
   with the changelog entry as its text.

`~/BigMoney/big-money deploy` installs by commit, not by version, so deploying
between releases still works; `status` prints the version and the commit.

## Where the version shows and is compared

- **Settings → About:** the client version, the server version (from the sync
  server's `/info`), and "Based on Actual Budget v26.11.0"
  (`ACTUAL_BASE_VERSION` in `packages/desktop-client/src/util/versions.ts`).
- **Update check:** when "notify me when updates are available" is on, the app
  asks GitHub for the latest release of `zchhuang/big-money` and compares it
  with its own version. Only published releases count, not tags. A release on
  Actual's year.month line (26.x or later) is never reported as newer, because
  the fork's repository still carries Actual's `v26.*` tags.
- **Mac app:** Electron and the Mac bundle's `CFBundleShortVersionString` take
  the version from `packages/desktop-electron/package.json`.
- **iPhone app:** `MARKETING_VERSION` in the Xcode project; `release:ios` also
  passes the package version.
- **CLI:** `actual --version` reads `packages/cli/package.json`.

Actual's own release tooling (`packages/ci-actions/bin/get-next-package-version.ts`,
the `release-notes.yml` cut on a `release` branch) follows Actual's year.month
scheme and is not how Big Money releases.
