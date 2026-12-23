# Big Money releases and versions

Big Money has its own version line, separate from Actual Budget's. It started
at **1.10.0** on 2026-12-18. The fork itself is based on Actual **v26.11.0**
(tag `big-money-base-v26.11.0`); Settings → About shows both.

## The scheme

`MAJOR.MINOR.PATCH`, counted by Big Money alone. **Every deploy to the real
server is a release** (owner's rule, 2026-12-20): it carries a newer version
than the one running, and its changes are in [CHANGELOG.md](../../CHANGELOG.md).

| Change                                        | Bump  | Command                   | Example         |
| --------------------------------------------- | ----- | ------------------------- | --------------- |
| A release: the work merged since the last one | minor | `yarn version:bump`       | 1.10.0 → 1.11.0 |
| A fix to the last release only                | patch | `yarn version:bump patch` | 1.11.0 → 1.11.1 |
| A big change: a new era of the app            | major | `yarn version:bump major` | 1.x → 2.0.0     |

Minor numbers keep counting past 9 (1.9 → 1.10 → 1.11). A major bump is for a
change big enough that the owner would call it a new app (a redesign, a new
storage model, a rewrite of a core screen); ask the owner when unsure.

## The changelog

Each pull request still adds one note to `upcoming-release-notes/` (the
`writing-release-notes` skill; CI checks it). A release moves every waiting
note into a new entry at the top of `CHANGELOG.md`, under its version and date,
grouped as Features, Enhancements, Bugfixes and Maintenance, with a link to the
pull request that added it, and deletes the notes. So the notes folder holds
what is merged but not released, and the changelog holds what each version
brought. CI skips the release-note check on a pull request that changes
`CHANGELOG.md`, because a release removes notes instead of adding one.

## Cutting a release

1. On a branch from `main` with enough history for the pull request links
   (`git fetch --depth=1000 origin main` in a shallow clone), run
   `yarn version:bump` (or `patch` or `major`). It sets the same version in the
   root and every package `package.json` and the iPhone app's
   `MARKETING_VERSION`, and writes the changelog entry. It refuses, changing
   nothing, when there are no notes, a note has no known category, or an exact
   version is not newer.
2. Read the new entry; edit the wording if a line is unclear. Add the change
   to a PR, `[AI] Release 1.11.0`, and merge it. Work can also ride along:
   a feature PR may end with its own release commit.
3. Tag the merge commit `v1.11.0` and publish a GitHub release from that tag
   (`gh release create v1.11.0 --notes-file <the entry>`), so the app's update
   check sees it.
4. `~/BigMoney/big-money deploy`.

`deploy` refuses a commit whose version is not newer than the running one and
says to cut a release first; nightly updates skip it and say so in `status`.
`deploy --same-version` overrides that, for an emergency only. `status` prints
the running version and the version waiting on `main`.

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
