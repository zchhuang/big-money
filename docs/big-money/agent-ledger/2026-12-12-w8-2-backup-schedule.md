# 2026-12-12 — W8.2 M2: scheduled backups, retention, health and the owner's alert (`claude/w8-2-m2-backup-schedule`)

- **Scope/branch:** `claude/w8-2-m2-backup-schedule`, from main f91b55c4b
  (after #87 and #85). Plan `plans/w8-2-backup.md` M2, plus the coordinator's
  three follow-ups from the #87 re-review.
- **Follow-ups from #87:**
  - Desktop and server timeouts: the desktop app waited 20 s for its server,
    which waits up to 30 s for the data-folder lock. The desktop now waits
    60 s (`desktop-electron/sync-server-timing.ts`: the lock wait plus 30 s
    for migrations and startup). Its mirror of the server's constant
    (`SERVER_LOCK_WAIT_MS`, exported from `server-lock.ts`) is kept equal by a
    test that loads the server's module.
  - The lock logs `Waiting for another Big Money server, or a restore, to
    stop using <folder>…` once while it waits. A lock file it cannot create
    or lock fails with its path, the folder and SQLite's code (`Is the data
    folder … writable, and on a local disk?`).
  - The lock module now keeps each held lock's connection referenced, so the
    lock lasts until `release()` or exit, whatever the caller keeps.
    Deleting `serverLock =` in `app.ts` is therefore harmless by design;
    deleting the acquire fails `app.test.ts`.
  - `--allow-unknown`: the prompt is `backups/confirm.ts`, tested for end of
    input, a closed terminal, other answers and a piped `restore`. The test
    found that `printf restore |` (no newline) was read as a no; fixed.
- **M2 changes** (`packages/sync-server/src/backups/`):
  - `jobs.ts`: `backups.run`, a `system` job on `BACKUP_SCHEDULE` (default
    `0 3 * * *`, `BACKUP_TIMEZONE`), run once at start until one succeeds;
    3 attempts with 5–30 min backoff; errors are our own codes and text
    (`backup.ENOSPC`, `backup.no-recipients` with action `configuration`),
    never a path. After the backup it prunes; a failed prune is logged and
    left for the next run.
  - `retention.ts`: newest per day, ISO week and month for the 7, 4 and 12
    most recent periods that have a backup (UTC); only our own names are
    ever deleted, with their checksum files. `LocalTarget.remove`.
  - `startup.ts` (from `app.ts`, after the lock): removes stale backup and
    restore staging, then backs up read-only before pending migrations and
    stops the upgrade if that fails (`BACKUP_BEFORE_MIGRATIONS=off` skips).
  - `health.ts`: `/health` gains `backups` (`lastSuccessAt`, `lastFailureAt`,
    `failing`, `stale` after 48 h); times and flags only.
  - `runtime.ts`: the layout, version and job deps from the environment.
    Backups register without Plaid; with backups off their schedule is
    removed.
  - Alert (W10), as the coordinator approved: `backup.attention`
    (`alerts/sources/backup-attention.ts`), key `backup:server`, raised only
    on the server owner's personal profile (new `serverOwnerProfileId`: the
    oldest personal profile of an owner user; none means no alert and one
    warning per run, without data). Evaluated after every backup attempt and
    in the sweep, only while alerts (Plaid) are on; no change to the alert
    model. The payload's `code` is a closed set (`backups/problems.ts`:
    `key`, `folder`, `space`, `access`, `other`), each with one fixed phrase.
    Every failed run logs `Backup failed (<job code>): <phrase> <next step>`,
    which with alerts off is what the owner has besides `/health`. loot-core's
    `AlertEntity` has the new type, and the inbox (alerts M2, merged from
    main) shows it as "Server backups" with the same fixed phrases and only
    Dismiss (`alertMessages.ts`, `AlertRow.tsx`). It also fixes "resolved
    now ago" for any alert resolved within a minute ("resolved just now").
- **Review of #100 at 35de56aba (coordinator):**
  - Must-fix: pruning deleted the backup made before an upgrade (same name
    pattern, one per UTC day). Pre-upgrade backups are now named
    `…-pre-upgrade-<from>-<to>` with schema levels (newest migration before
    and after; the server records no last-run app version), and the newest
    3 are kept outside the 7/4/12 periods. Test: an upgrade at 00:30 UTC,
    then the 03:00 run and a second run; the pre-upgrade backup survives.
  - Retention also keeps the backup just written, and gives a name dated
    more than a day ahead no slot while never deleting it.
  - The time zone in use is logged at scheduling and with each run;
    `BACKUP_TIMEZONE` and the Docker UTC default are documented.
  - iCloud placeholders (`.<name>.icloud`) count and prune as their
    backups; our `.<name>.partial` files older than a day go at each run's
    start.
  - The owner query no longer requires a user name, so a server upgraded
    from a shared password still alerts its owner. Owners with an account
    rank first: a fresh dev server kept the unnamed placeholder (owner = 1,
    with a personal profile) beside the real owner, and dropping the filter
    outright sent the alert there (found in the manual check).
  - The desktop app waits without limit while the server says it is backing
    up before an upgrade (`server-backing-up` / `server-backed-up` over the
    parent port, names kept equal by a test), then 30 s for startup.
  - The inbox hint ends with "Check the server log or /health for
    details."
- **Re-review of dd3a98081 (coordinator):**
  - Must-fix: after `server-backing-up` the desktop app waited forever,
    even when the server exited (a failed backup exits 1) or the backup
    stalled. The wait now ends on the child's `exit` or `error` at any
    phase. While backing up, a 5-minute no-progress timer is reset by
    `server-backup-progress` messages. The server sends these at most every
    10 s, and only when its byte count (snapshot, archive written, upload
    read) has grown, so a stalled write stays silent. A backup failure
    stops the server and shows a startup-error screen
    (`SyncServerBackupFailure`).
  - `removeStalePartials` handles each file in its own try.
  - The owner query treats a NULL user name as unnamed (COALESCE).
  - Which profile receives backup alerts is logged once per start; the
    fallback to the unnamed owner has a test.
  - The restore prompt: the only yes is a line that is exactly `restore`
    (typed, or piped with or without a newline); end of input before any
    line is a no (`confirm.test.ts`).
- **Docs:** BACKUP.md (scheduled backups, pruning, before migrations,
  `/health`, the alert, lock messages, the 60 s desktop wait), ALERTS.md (the
  new source), ARCHITECTURE_LEDGER L024, ROADMAP W8 progress, the
  sync-server guide, the plan (M2 checked, Surprises), and release note
  `w8-2-backup-schedule.md`.
- **Checks:** see the PR's Testing section for the commands and counts. New
  tests: `retention.test.ts`, `jobs.test.ts` (real job framework, fake
  clock), `startup.test.ts`, `confirm.test.ts`, `app.test.ts`,
  `backup-attention.test.ts` (verdicts, closed codes), `profiles/repository.test.ts`
  (owner profile: another person's older profile, two owners, none), three
  in `background-jobs.test.ts` (backups without Plaid; owner-only alert from
  raise to resolve; no owner profile warns and raises nothing), three in
  `server-lock.test.ts`, and `desktop-electron/tests/sync-server-timing.test.ts`.
  Mutations each turned tests red: `app.ts` taking no lock; no backup before
  migrations; no last line in the prompt; prune ignoring retention;
  configuration errors retried; no first run; non-ISO weeks; a backup with
  nothing pending; no wait log; no alert evaluation after a backup; every
  profile alerted; an alert that never resolves; no warning without an owner
  profile; owner chosen by user order; no failure log; errnos not mapped. Manually, on a built server with a one-minute schedule
  and scratch data: the first backup at start, the scheduled one a minute
  later replacing it (same day), last month's backups and `notes.txt` kept,
  `/health` showing the status, exit 143 on SIGTERM. In the app, on a
  production build with throwaway Plaid values and no backup key, driven in
  Playwright's Chromium (the desktop browser pane blocks shared-worker
  requests): the failure log and the no-owner-profile warning before
  sign-up, the action alert in the inbox after it, and Resolved after a
  restart with a throwaway public key. Screenshots in
  `docs/pr-evidence/w8-2-backup-alert/`.
- **Remaining:** M3 (S3-compatible target, optional); W8.3 (export, deletion,
  vault key rotation). Not verified: opening a backup with the standard `age` CLI.
