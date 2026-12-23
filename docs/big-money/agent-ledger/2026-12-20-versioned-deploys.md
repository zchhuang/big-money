# 2026-12-20 — Version every deploy and keep a changelog (claude/versioned-deploys)

- **Task:** owner's rule that every deploy bumps the client version and adds a
  changelog entry, and that big changes bump the major version.
- **Changes:** `bin/bump-version.mts` now also moves every note in
  `upcoming-release-notes/` into a new top entry of `CHANGELOG.md` (grouped by
  category, linked to the PR that added the note) and deletes the notes; it
  takes `major`, refuses an exact version that is not newer, and refuses a
  release with no notes or an unreadable note before writing anything.
  `big-money deploy` reads the target commit's `package.json` and refuses a
  version that is not newer than the running one (`--same-version` overrides;
  nightly records and skips); `status` shows the waiting version. The
  release-notes CI check skips PRs that change `CHANGELOG.md`.
- **Cleanup:** deleted the 135 notes that were already in
  `upcoming-release-notes/` at `big-money-base-v26.11.0`. They are Actual's
  own, none by the owner, and would otherwise land in Big Money's first
  changelog entry.
- **Brought up to date with #231** (2026-12-23), which released 1.11.0 with a
  hand-written CHANGELOG.md while this was open: this branch's own 1.11.0 is
  dropped in the merge and #231's entry kept. The notes #231's entry lists
  (and its own `changelog.md`) are deleted, as are the 175 Big Money notes from
  before 1.10.0, which predate the changelog and stay in git history. Only
  this PR's note is left, for 1.12.0.
- **Decision:** the version check compares numbers, not commits, so a branch
  deploy needs a bump or `--same-version` too. The running tool is the old
  one until this merges and deploys, so deploying this needs a 1.12.0 release
  (or `--same-version` once).
- **Docs:** RELEASES.md (scheme, changelog, cutting a release), SERVER.md
  (deploy step 1), AGENTS.md (release-note line).
- **Not done:** no in-app "What's new" screen reads CHANGELOG.md yet; tagging
  and the GitHub release are still a manual step.
