# 2026-12-15 — Manage the owner's server on a Mac (claude/server-manager)

W8. The owner wants the real server always on, a separate one for testing, and
updates only by hand or at night.

- `bin/big-money-server/`: `releases.mts` (build beside the running version,
  switch, put version and data back on failure, undo), `launchd.mts` (macOS
  service), `checks.mts` (GitHub checks), `cli.mts`, `run.sh`. Guide:
  [SERVER.md](../SERVER.md).
- `yarn start:test-server`: the checkout on port 5007 with its own data, and
  Plaid and backups off.
- Decisions: the real server runs from its own clone, never a working checkout.
  A new version starts as a copy of the running one, which takes almost no disk
  space on APFS. `undo` keeps today's data and so refuses across a migration.
  Nightly is off until the owner turns it on, and never retries a version that
  failed or was undone.

Review (an independent agent) found eight problems, all fixed here: a cut-off
switch left the unproven version in place and could restore a half copy (now a
record on disk and `recover`, which `run.sh` runs before each start); `main` had
no test run to require (`check.yml` pushed on `master`; now `main`); a failed
stop left the server down; another server on the port passed the health check;
data outside `data/` was unprotected; a Homebrew upgrade broke the command;
`install` twice, and `restart` during an update, were unsafe; `deploy` could go
back past a migration.

Checks: 17 tests in `bin/__tests__/big-money-server.test.ts`. On the owner's
Mac, with a trial home, label and port and no real data: install, restart after
`kill -9`, a good update (38 s, about 2 s offline), an update that crashes at
start (old version and data back), undo, and a nightly run started by launchd.

Not checked: a reboot, a power cut, a Node upgrade, an update with a migration.
