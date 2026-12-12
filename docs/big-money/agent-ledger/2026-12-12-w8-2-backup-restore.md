# 2026-12-12 — W8.2 M1: backup and restore from the command line (`claude/w8-2-backup-restore-0acf11`)

Moved here from `AGENT_LEDGER.md`, where it was first written on this branch, when main froze that file (#91).

- **Scope/branch:** `claude/w8-2-backup-restore-0acf11`, from main c04312d11.
  Plan `plans/w8-2-backup.md`, approved by the coordinator with five
  conditions (what is not in a backup and how restore reports a missing or
  wrong vault key; the private key never on the server; a real drill with
  negative cases; M2's alert and `/health`; `--replace` folders never pruned).
- **Changes:**
  - `sync-server/src/backups/`: `models.ts` (manifest, errors with owner
    messages), `snapshot.ts` (online SQLite backup of `account.sqlite` and
    group databases, blob copies listed from the snapshot), `archive.ts` (tar
    then age to public keys; extract only known paths), `local-target.ts`
    (atomic writes, `.sha256` beside each backup, 0600 files, 0700 folders it
    creates), `service.ts` (`createBackup`), `restore.ts` (`restoreBackup`:
    outer checksum, manifest, integrity, known migrations, vault key, empty
    target or `--replace` move-aside), `keys.ts`, `config.ts`.
  - Scripts `backup:keygen`, `backup:now`, `backup:restore`.
  - `migrations.ts` exports `migrationTitles` and `migrationStatePath`;
    `util/prompt.ts` exports `askForPassword` for the hidden key prompt.
  - Dependencies pinned: `age-encryption` 0.3.1 (BSD-3-Clause; `@noble` and
    `@scure` deps MIT) and `tar` 7.5.22 (BlueOak-1.0.0, already in the
    lockfile).
  - Docs: BACKUP.md (setup, two keys, runbook, drill), ARCHITECTURE_LEDGER
    L024 (numbered L023 until main took it for alerts), ROADMAP W8 progress, the sync-server guide, a release note.
- **Decisions:** restore does not run migrations itself; the server runs them
  on its next start, with the vault key in its environment, as after any
  upgrade (the plan said restore would). The restored folder does not keep
  `manifest.json`.
- **Checks:** `backups.test.ts` (15 tests): the drill (seed with sealed Plaid
  placeholder token and financial rows, back up, wipe, restore, migrate,
  sign in, budget blob and sync messages byte-equal, token and transactions
  open with the vault key), permissions, restore from an older migration
  state, dry run, and refusals (wrong backup key, public key as private key,
  wrong and missing vault key, truncated archive with and without its
  checksum file, tampered manifest checksum, non-empty target and
  `--replace`, unknown migration, not an age file, no or private-key
  recipients, key file written once at 0600). Turning off the vault check or
  the manifest check each turns its test red. Manual drill on built scripts
  with demo data: keygen, a real server, sign-up and a budget upload,
  `backup:now` while it ran, `shasum -c`, the archive opened with
  `age-encryption` and listed by system `tar`, dry run, refusal of a
  non-empty target, restore, a second server on the restored folder: sign-in,
  the old session, and the downloaded budget byte-identical.
- **Remaining:** M2 (schedule, 7/4/12 retention, backup before migrations,
  `/health`, W10 alert for a failed or 48-hour-missing backup, cleanup of
  stale `.backup-tmp`), M3 (S3-compatible target), W8.3 (export, deletion,
  vault key rotation).
- **Review fixes (coordinator, 2026-12-12, on 6d4def1f9):**
  - A failed `--replace` kept neither copy. Restore now removes the manifest,
    copies the old history and sets permissions on the staged copy before
    the target is touched; the swap puts the old folder back on failure
    (`restore-failed`), or names it (`restore-rollback-failed`). File
    operations are injectable (`fileOps`); a failure injected at each of the
    five steps leaves the old data byte-equal with no leftovers.
  - Restoring under a running server: `server-lock.ts`. The server takes
    `.server.lock` (pid, host) in `app.ts` before migrations, waiting up to
    5 s for a restarting holder; a second server refuses. Restore refuses a
    live or other-host lock (`server-running`), before staging and again
    right before the swap. Verified on a built server: the second server and
    a `--replace` restore were both refused, and the restore succeeded once
    the server was stopped.
  - Forged backups: `history.ts` records each backup's checksum in
    `backup-history.log` in the data folder; restore refuses unrecorded ones
    (`unknown-backup`, with the manifest's time and new `host`) unless the
    owner passes `--allow-unknown` and types `restore` (`restore-declined`
    otherwise). `--replace` carries the old history over. BACKUP.md
    describes the threat.
  - Hostile archives: `listArchive` reads every header first and refuses
    links, non-files, unknown, absolute or `..` paths and repeats
    (`unsafe-archive`); entries must equal the manifest's files and sizes
    before extraction (`checksum-mismatch`, `size-mismatch`), which caps what
    is written. Tests forge raw tar blocks for each case.
  - Nits: group databases open read-only; stale `.backup-tmp/run-*` and
    `.big-money-restore-*` (an hour old) are removed by each run; BACKUP.md
    states that restore writes the default layout (the script notes it when
    the env sets another) and gives the `age` command for the drill.
  - Checks: `backups.test.ts` 36 and `server-lock.test.ts` 5 pass. Mutations
    each turned their tests red: no rollback; the staged steps after the
    swap (the old order); no running-server check; provenance ignored;
    `listArchive` without its type, path or duplicate check; no
    header-manifest check; the lock never refusing or never waiting.
- **Second review fixes (coordinator, 2026-12-12, on b9863a9bf):**
  - The pid-file lock is gone (not released on SIGTERM, trusted reused pids,
    lost to a fast desktop restart). `server-lock.ts` now holds an exclusive
    SQLite lock (`locking_mode=EXCLUSIVE` plus a write) on
    `<data>/.server.lock.sqlite` through an open connection; the OS releases
    it however the process ends. `app.ts` holds it for the server's lifetime,
    retrying for 30 s, then exits with a clear message. A 250 ms busy wait
    rides out two processes trying at the same moment (with none, both could
    be refused). Restore takes the same lock and holds it for its whole run.
  - Restore stages inside the target and swaps contents: old entries move to
    `<target>/.before-restore-<time>/`, the target itself is never renamed
    (Docker's `/data` mount point). A target restore created is removed if
    the restore fails.
  - `createBackup` writes and hashes the ciphertext, records it in the
    history, then uploads, so an upload whose reply is lost is still known.
  - `--allow-unknown`: the end of input is a no; BACKUP.md shows
    `echo restore | … --allow-unknown` and says the data folder must be on a
    local disk (not NFS, SMB or iCloud) and never shared by two containers.
  - Checks: `server-lock.test.ts` 6 (child processes: SIGKILL and SIGTERM
    free the lock at once, two starting together let one in, a stopping
    holder is waited for, a stuck one gives a clear error) and
    `backups.test.ts` 37 pass; the lock suite passed 10 runs in a row.
    Mutations each turned tests red: a release that does nothing; restore
    taking no lock or never releasing it; recording after upload (only the
    lost-reply test); renaming the target folder itself.
