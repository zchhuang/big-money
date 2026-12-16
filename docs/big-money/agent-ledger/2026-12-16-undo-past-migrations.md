# 2026-12-16 — Undo any update (undo-past-migrations)

- **Task:** the owner asked that updates never cost saved data. First of three
  storage fixes, on `claude/undo-past-migrations`.
- **Changes:** `bin/big-money-server/releases.mts` keeps each pre-update copy for
  a week; `undo --old-data`, `undo <version> --old-data`, and copies in `status`.
- **Decisions:** L048. SERVER.md says what happens to things entered since.
- **Checks:** in the PR, with a trial server taken across the real
  `1798300000000-inference-names` migration and back.
- **Not verified:** the owner's server, a real bank, the Mac app's rebuild after
  an undo, a real power cut.
- **Limits:** the update that installs this runs with the old tool, which keeps
  no copy; SERVER.md gives the way round it. Copies are on the same disk.
