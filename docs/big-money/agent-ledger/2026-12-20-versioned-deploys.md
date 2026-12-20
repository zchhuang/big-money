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
- **Decision:** the version check compares numbers, not commits, so a branch
  deploy needs a bump or `--same-version` too. The running tool is the old
  one until this merges and deploys; the first deploy of it moves 1.10.0 to
  1.11.0 either way.
- **Docs:** RELEASES.md (scheme, changelog, cutting a release), SERVER.md
  (deploy step 1), AGENTS.md (release-note line).
- **Not done:** no in-app "What's new" screen reads CHANGELOG.md yet; tagging
  and the GitHub release are still a manual step.
