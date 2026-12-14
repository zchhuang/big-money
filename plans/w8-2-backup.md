---
slug: w8-2-backup
status: in-progress
created: 2026-12-12
---

# W8.2 — Backup and restore for the self-hosted server

## Purpose

The owner self-hosts the sync server, and it is about to hold real bank data.
The roadmap (W8.2, gate G1) requires tested backup and restore of that storage,
with keys protected separately, before any real bank is connected. When this
plan is done, the server writes encrypted backups on a schedule to a folder the
owner chooses, prunes old ones, and the owner can restore a backup onto a fresh
data directory with one command, after an upgrade too. An automated drill proves
it on every CI run.

## Requirements

- Tested backup **and** restore of everything the server must bring back.
- Keys kept separately: a backup is useless without a key that is not stored
  beside it, and never in the repo, logs or chat.
- Consistent while the server runs (SQLite online snapshot; budgets mid-sync).
- Local folder or external disk first; optional off-site target later,
  pluggable; the provider only ever sees ciphertext.
- Scheduled through the W8.1 job framework; daily, weekly and monthly backups
  kept, older ones pruned. Checksum, manifest and format version.
- Restore command with a dry-run verify; refuses to overwrite a live data
  directory without an explicit flag; works across upgrades (migrations).
- An automated restore drill (seed, back up, wipe, restore, assert sign-in,
  budgets, financial data and Plaid-token placeholders), plus a manual drill
  for the owner.
- Say whether data export and deletion (also W8.2) are in or deferred.

## What the server stores (inventory)

Everything lives under the data directory (`config.dataDir`, `ACTUAL_DATA_DIR`).

| Data                                                                   | Where                                                                                            | Already encrypted?                                                                   | In the backup?                                    |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ | ------------------------------------------------- |
| Accounts, password hashes (argon2id), hashed sessions, invites         | `server-files/account.sqlite` (`users`, `user_credentials`, `auth`, `sessions`, `invites`)       | Hashes only                                                                          | Yes                                               |
| Budget list, owners, sharing, encryption key ids                       | `account.sqlite` (`files`, `user_access`)                                                        | No                                                                                   | Yes                                               |
| Profiles and members (W6.1)                                            | `account.sqlite` (`profiles`, `profile_members`)                                                 | No                                                                                   | Yes                                               |
| Connector secrets per profile                                          | `account.sqlite` (`profile_secrets`, `profile_secrets_waiting`)                                  | Sealed: vault key                                                                    | Yes                                               |
| Plaid items, link sessions, webhook events                             | `account.sqlite` (`plaid_items`, `plaid_records`, `plaid_link_sessions`, `plaid_webhook_events`) | Tokens and metadata sealed: vault key; ids and state plain                           | Yes                                               |
| Financial store: accounts, observations, portfolio, transfers, refunds | `account.sqlite` (`financial_*`, `portfolio_*`)                                                  | Payload columns sealed: vault key; ids, dates, status plain                          | Yes                                               |
| Jobs, runs, schedules (W8.1)                                           | `account.sqlite` (`jobs`, `job_runs`, `job_schedules`)                                           | No                                                                                   | Yes                                               |
| Alerts (W10, landing now)                                              | `account.sqlite` (new tables)                                                                    | Per W10                                                                              | Yes, with no extra work                           |
| Budget files                                                           | `user-files/file-<id>.blob`                                                                      | Only if the owner turned on Actual's end-to-end encryption (key never on the server) | Yes                                               |
| Sync messages                                                          | `user-files/group-<id>.sqlite`                                                                   | Same as above, per message                                                           | Yes                                               |
| Migration state                                                        | `<dataDir>/.migrate`                                                                             | No                                                                                   | Yes                                               |
| Vault key                                                              | `PLAID_ENCRYPTION_KEY`, env only                                                                 | —                                                                                    | **Never**                                         |
| `config.json`, `.env*`                                                 | deployment                                                                                       | May hold secrets                                                                     | **No**: part of the deployment, kept by the owner |

Two consequences. Much of `account.sqlite` is plain (emails, budget names,
account ids, dates, job history), and budgets are plain unless the owner uses
Actual's encryption, so the whole backup must be encrypted, not only the vault
columns. And a restored server needs two keys: the backup key to open the
backup, and the vault key to open sealed bank data inside it.

## Decisions

1. **Encryption: public-key `age` with the private key offline.**
   Decision: backups are `tar` archives encrypted to an
   [age](https://age-encryption.org) X25519 recipient, using the
   `age-encryption` package (typage, BSD-3, pure JS on the audited `@noble`
   libraries) and `tar` (already in `yarn.lock`). The server is configured with
   the **public** recipient only (`BACKUP_RECIPIENTS`, not a secret). The
   private identity never touches the server: the owner keeps it in their
   password manager and on paper, and supplies it only to restore. Several
   recipients are allowed (say, a password-manager key and a paper key in a
   safe). Because the format is standard, a backup can be opened without our
   code: `age -d -i key.txt b.tar.age | tar x`.
   Trade-off: two new runtime dependencies. Rejected: (B) a symmetric
   AES-256-GCM key with our own container and no new dependency, because the
   server would have to hold the backup key, so anyone with the server disk
   (or its env file) could open every backup, and the format would be ours to
   get right; (C) delegating to restic or borg, which are excellent but an
   external binary the owner must install and keep, absent from the desktop
   app, and still needing our consistent snapshot step.

2. **The backup key and the vault key are different, and the vault key is
   never in a backup.**
   Decision: the backup holds sealed values as they are. Restoring needs the
   age identity _and_ `PLAID_ENCRYPTION_KEY`. A leaked env file then opens no
   backup, and a leaked backup key opens backups whose bank data is still
   sealed. If the owner made them the same (impossible here: one is an age
   key, one a 32-byte AES key), one leak would open everything. The cost: the
   owner must keep two secrets; losing the vault key loses sealed bank data
   (tokens can be re-linked; sealed history cannot). BACKUP.md says so and has
   the owner store both, as separate password-manager entries plus paper.
   Restore's verify step checks that the vault key given opens a sealed value
   (reusing `keyOpensSealedData` in `profiles/secrets.ts`), so a wrong key is caught
   during the drill, not after a disaster.

3. **Consistency: SQLite online backup, files listed from the snapshot.**
   Decision: snapshot `account.sqlite` with better-sqlite3's `db.backup()` on
   the server's own connection (`getAccountDb()`), which copies pages without
   blocking writers and restarts if another connection writes. Then, for each
   `files` row in **that snapshot**, back up its group database the same way
   (own connection) and copy its blob (`atomicWriteFile` makes blob writes
   atomic, so a copy sees an old or new file, never half). Then `.migrate`.
   A budget synced between the account snapshot and its blob copy is at most
   one sync newer than the row describing it, which Actual's sync already
   tolerates (the client re-sends what the server lacks). Blobs with no row in
   the snapshot are left out. Plaintext staging goes to `<dataDir>/.backup-tmp`
   (mode 0700), removed in `finally` and on startup.
   Trade-off: not a point-in-time copy across files. Rejected: stopping
   writes during a backup (needless for a one-person server) and `VACUUM
   INTO` on a second connection (holds a read lock that, in rollback-journal
   mode, blocks commits for the whole copy).

4. **Integrity: a manifest inside, a checksum outside.**
   Decision: the archive starts with `manifest.json`: format version, app
   version, last applied migration, creation time, and per-file path, size and
   SHA-256. Beside each `<name>.tar.age` the target writes `<name>.sha256` of
   the ciphertext, so a destination can be checked without the key. age's
   authentication catches any change on decrypt; restore then checks every
   file against the manifest and runs `PRAGMA integrity_check`.

5. **Destinations: a pluggable target, local folder first.**
   Decision: `BackupTarget { put, list, get, remove }`. The first target is a
   local folder, which also covers an external disk and an iCloud Drive or
   Dropbox folder (the client app does the upload). Files are written to a
   temporary name and renamed when complete. An S3-compatible target
   (Backblaze B2, Cloudflare R2) is a later, optional milestone. What a
   provider sees: file names (timestamps), sizes, timing and the ciphertext
   checksum; never contents, names of budgets, or keys.

6. **Schedule and retention: a system job, grandfather-father-son.**
   Decision: a `backups.run` job, owner `{kind: 'system'}`, on a cron
   schedule (default 03:00 local), registered only when `BACKUP_DIR` and
   `BACKUP_RECIPIENTS` are set, so the server is stock Actual without them.
   After a successful backup a prune step keeps the newest per day for 7
   days, per ISO week for 4 weeks and per month for 12 months, and deletes
   only files matching our own name pattern. The last backup time and result
   show in `/health`; a backup older than 36 hours is reported as stale (W10
   can alert on it later). A backup also runs before startup applies pending
   migrations, so every upgrade has a way back.

7. **Restore: a CLI onto a fresh directory.**
   Decision: `yarn workspace @actual-app/sync-server backup:restore <file>
   --to <dir> --identity <keyfile> [--dry-run] [--replace]`. The identity is
   read from a file or a hidden prompt, never from argv or env. Steps: decrypt
   to staging; check the manifest, every checksum, and the format version;
   refuse a backup whose last migration this code does not know (it came from
   a newer server); write into `<dir>`; `PRAGMA integrity_check`; list the pending
   migrations, which the server runs on its next start (see Surprises); open
   one sealed value with the vault key if given; print counts (accounts,
   budgets, profiles, connections, financial records). `--dry-run` does all of
   it in staging and deletes it. A non-empty `<dir>` is refused; with
   `--replace` the old contents are moved to `<dir>.before-restore-<time>`,
   never deleted. Also `backup:now` (one backup on demand) and `backup:keygen`
   (writes a new identity to a file the owner names, mode 0600, and prints
   only the public recipient).
   What a restore brings back as it was: sessions (hashed), so devices stay
   signed in; jobs, whose expired leases are recovered as `lost` and retried;
   Plaid items as of the backup, so a later-removed item reappears and fails
   with a reauthorize error, and cursors rewind (ingestion is idempotent by
   import id, so re-fetched rows do not duplicate). BACKUP.md lists these.

8. **Export and deletion: deferred to their own plan (W8.3).**
   Decision: not in this plan. Backup is whole-server and owner-run; export
   and deletion are per person or profile, need the app UI and W6's
   ownership rules, and deletion must revoke provider access (Plaid
   `/item/remove`) and billing. Mixing them would hold the backup gate
   hostage to UI work. What this plan does say: deleted data stays in
   backups until pruned (12 months by default), and BACKUP.md states it. Vault
   key rotation (re-sealing every value) is likewise its own change.

## Milestones (one PR each, tests written to fail first)

### M1. Back up and restore from the command line

- Change: `src/backups/` (models, `snapshot.ts`, `archive.ts` with age and
  tar, `targets/local.ts`, `restore.ts`, `service.ts`); scripts
  `backup:keygen`, `backup:now`, `backup:restore`; `docs/big-money/BACKUP.md`
  with setup, key keeping and the restore runbook; ledger entries; release
  note.
- Acceptance: the drill test seeds a server in a temp data dir (an account
  with a password, a budget blob and group database with messages, a
  profile, a Plaid item whose token is a sealed placeholder, financial
  accounts and observations, a schedule), backs up, deletes the data dir,
  restores into a new one and asserts: sign-in with the password works, the
  budget lists and its blob and messages are byte-equal, the financial store
  returns the records, and the Plaid token opens to the placeholder with the
  vault key. Negative tests: wrong identity, tampered archive, a non-empty
  target without `--replace`, a backup naming an unknown migration, and
  restore after upgrade (data dir built at an older migration, restored and
  migrated forward).
- Verification: `yarn workspace @actual-app/sync-server test src/backups`
  passes and fails with restore disabled; `yarn typecheck`, `yarn lint:fix`,
  `yarn test --no-cache` clean; the manual drill in BACKUP.md run once against
  a dev server with demo data.

### M2. Scheduled backups, retention and health

- Change: `backups.run` job and schedule, prune step, backup before
  migrations, `/health` fields, docs.
- Acceptance: tests with a fake clock show a scheduled run writes a backup,
  pruning keeps exactly the 7/4/12 set, foreign files in the folder are never
  touched, a failure is a retryable job error with no paths or secrets in its
  text, and with no backup config nothing registers.
- Verification: the package tests plus `yarn test --no-cache`; a dev server
  with a 1-minute schedule writes and prunes in a scratch folder.

### M3. Off-site S3-compatible target (if the owner wants it)

- Change: `targets/s3.ts` behind the same interface (S3 API, so B2 and R2
  both work), credentials from env, docs for the chosen provider.
- Acceptance: contract tests shared with the local target, run against a
  local S3-compatible stub; one manual upload and restore against the owner's
  bucket, done by the owner.
- Verification: package tests; the owner's manual run.

## Out of scope

- Data export and deletion, vault key rotation (decision 8).
- Backing up the owner's devices, or the desktop app's local budgets (the
  self-hosted migration uploads them to the server, which then covers them).
- `config.json` and env files; the owner keeps them with the deployment.
- Point-in-time recovery between backups.

## Risks

- **A lost identity or vault key makes backups useless.** BACKUP.md has the
  owner store both twice and run the manual drill after setup; M2 could add a
  reminder later.
- **Backups outlive deletions** for up to 12 months; documented.
- **A new runtime dependency** (`age-encryption`); pinned, and the drill test
  catches a format break. Standard `age` can still open old backups.
- **Event-loop stalls on a large budget**: the snapshot is page-stepped and
  the archive streamed; the drill logs the time taken on demo data.

## Open questions for the owner

1. **Destination.** Recommend: an external disk or local folder now, plus
   the same backups dropped into an iCloud Drive folder for off-site (no new
   code; ciphertext only). Backblaze B2 with object lock (M3) if you want
   protection from a compromised Mac deleting them.
2. **Schedule.** Recommend daily at 03:00 local, plus one before every
   upgrade's migrations.
3. **Where the key lives.** Recommend an age key in your password manager and
   a second, paper key in a safe, both as recipients; the vault key as its own
   password-manager entry, also on paper. Never on the server or in chat.
4. **Retention.** Recommend 7 daily, 4 weekly, 12 monthly.
5. **Dependencies.** OK to add `age-encryption` and `tar` to the sync server?

## Progress

- [x] M1 — CLI backup and restore, drill test, BACKUP.md
- [x] M2 — schedule, retention, health, backup before migrations, the
      owner's `backup.attention` alert (branch `claude/w8-2-m2-backup-schedule`)
- [x] M2.1 — backups on by default: default folder, the key made in the
      app (public half only to the server), `BACKUP=off` and an owner-only
      switch (branch `claude/w8-2-m2-1-backups-default`)
- [x] M3 — off-site target (optional): `backups.offsite` mirror to an
      S3-compatible bucket, `--from-offsite`, `backup:list` (branch
      `claude/w8-2-m3-offsite`); the owner's real-bucket run is still to do

## Surprises

- **M3: the `.sha256` beside an off-site backup proves nothing** against
  someone who can write the bucket; age's authentication does, and a test
  restores a tampered backup with a matching checksum to show it fails.
- **M3: aws4fetch's client retries on its own and builds a Request without
  `duplex`**, which Node needs for a streamed body. The target uses its
  signer with `fetch` directly, so the job's retries are the only ones.
- **M3: restore from off-site downloads outside `--to`**, into a private
  temporary folder: it is ciphertext, and the target must stay empty.

- **Restore does not run migrations.** Migrations use the server's config
  singleton and some need the vault key, so a separate run inside the restore
  command was fragile. Restore checks that it knows every migration in the
  backup and lists the pending ones; the server runs them on its next start,
  as after any upgrade. The drill test does exactly that.
- **Coordinator conditions (2026-12-12):** M2 adds a W10 alert for a failed
  backup or none in 48 hours, beside the `/health` status; `--replace`
  move-aside folders are never pruned.
- **Stock Actual's anonymous user** gets a personal profile too, so a fresh
  server has two profiles.
- **Review (2026-12-12):** a failed `--replace` could lose both copies;
  restoring under a running server lost its writes; anyone with the public
  key could plant a backup. Fixed by staging every fallible step before the
  swap with rollback, a server lock, and a backup history the restore
  checks (`--allow-unknown` and a typed confirmation otherwise). Archives are
  listed and checked against the manifest before anything is extracted.
- **Second review (2026-12-12):** a pid-file lock is not something the OS
  releases, so it can go stale or be outrun by a restart; replaced with an
  exclusive SQLite lock held by an open connection. Two processes taking it
  at the same instant can both be refused with no busy wait, so the lock
  waits 250 ms. Renaming the data folder fails on a mount point, so restore
  swaps its contents instead.
- **M2 (2026-12-12):**
  - **Decision (coordinator, 2026-12-12): the backup alert is a
    `backup.attention` source on the server owner's personal profile, key
    `backup:server`,** with no change to the alert model. A warning after 48
    hours without a success, an action when the last run failed for good;
    the payload is times and a code from a closed set with fixed phrases.
    With several owner profiles the oldest is chosen; with none, nothing is
    raised and each run logs a warning. Alerts stay on only with Plaid;
    without them, every failed run logs a line and `/health` shows it.
  - The stale threshold is 48 hours (the coordinator's), not the 36 the plan
    first said.
  - Retention counts periods that have a backup (restic's rule), so a
    server that was off keeps its last backups; the setup backup and the
    first scheduled one on the same day leave one.
  - `printf restore |` (no newline) was read as a no: readline gives a last
    unterminated line only to its `line` event. Fixed with a test.
  - The desktop app waited 20 s for its server, which waits 30 s for the lock:
    the desktop now waits 60 s, tied to the server's constant by a test.
  - The lock module keeps each held lock's connection referenced itself, so
    holding it no longer depends on `app.ts` keeping a variable.
  - Review: one backup per UTC day would have pruned the pre-upgrade backup
    on upgrade day. Pre-upgrade backups now carry a marker in their name
    and their own retention (newest 3).
