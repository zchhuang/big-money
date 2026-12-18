# Backup and Restore

W8.2 (plan: [plans/w8-2-backup.md](../../plans/w8-2-backup.md)). The sync
server writes an encrypted copy of everything it holds to a folder you choose,
and restores it onto an empty data folder with one command. Code:
`packages/sync-server/src/backups/`.

**Status (M2.1):** backups are on by default, into the data folder, with a
backup key the owner makes in the app ([On by default](#on-by-default)).
**M3:** an optional off-site copy to an S3-compatible bucket
(B2, R2), on top of M2's scheduled backups, pruning, a backup before every
upgrade's migrations and a `/health` status, and M1's backups on demand
(`backup:now`) and restore. The off-site code is tested against a local S3
stub only; a run against a real bucket is the owner's (below).

## What a backup holds

| In the backup                                                                                                                                                                | Not in the backup                              |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `server-files/account.sqlite`: accounts, sessions, budgets list, profiles, Plaid connections, financial records, equity and grant documents, connector secrets, jobs, alerts | The **vault key** (`PLAID_ENCRYPTION_KEY`)     |
| `user-files/`: every budget file and its sync messages                                                                                                                       | `config.json` and `.env` files                 |
| `.migrate`: which migrations ran                                                                                                                                             | The **backup private key**                     |
|                                                                                                                                                                              | `backup-history.log` and `.server.lock.sqlite` |

Sealed values (Plaid tokens, connector secrets, financial payloads, equity
grants and their documents) stay
sealed with the vault key inside the backup. Everything else in
`account.sqlite`, and every budget unless you turned on Actual's own
encryption, is plain, which is why the whole backup is encrypted.

Plaintext staging (`<data folder>/.backup-tmp/`, and
`.big-money-restore-*` inside a restore target) is private to you and removed
when each run ends. Each run, and each server start, also removes any left
over an hour ago by a crash.

A backup is made while the server runs: SQLite's online backup copies the
databases, and budget files are replaced atomically, so a copy is never half
written. A budget synced during the backup may be one sync ahead of the rest,
which Actual's sync already handles.

## Two keys, kept apart

| Key                                       | Opens                              | Where it lives                                                                                               |
| ----------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| **Backup key** (age, `AGE-SECRET-KEY-1…`) | The backup files                   | Your password manager, plus a printed copy in a safe. **Never** on the server, in the repo, in logs or chat. |
| **Vault key** (`PLAID_ENCRYPTION_KEY`)    | Sealed bank data inside the server | The server's environment, plus its own password-manager entry and a printed copy.                            |

The server holds only the backup key's **public** half (`age1…`), so it can
write backups but never read them. Someone who takes the server's disk, or the
backup folder, or both, cannot open a backup. Someone who has only the backup
key still sees sealed bank data as ciphertext. Keep them as two separate
entries. If you lose the backup key, your backups are unreadable. If you lose
the vault key, a restore brings back everything except sealed bank data: you
would link banks again, and sealed history is gone.

## Set up

Most owners need only [On by default](#on-by-default): make the key in the
app. This section is the environment setup, for a folder of your choosing or
a key made on the server. Run from the repository root.

1. Make the backup key. Name a file that does not exist yet:

   ```bash
   yarn workspace @actual-app/sync-server backup:keygen ~/backup-key.txt
   ```

   It prints the public key. The file holds the private key and is readable
   only by you.

2. Copy the whole file's contents into your password manager. Print a copy
   and store it somewhere safe. Then delete the file:

   ```bash
   rm ~/backup-key.txt
   ```

3. Store the vault key the same way if you have not yet: `PLAID_ENCRYPTION_KEY`
   from your server's environment, as its own password-manager entry, and on
   paper.

4. Set, in the server's environment:
   - `BACKUP_DIR`: the folder backups go to. An external disk, or a local
     folder, or a folder inside iCloud Drive or Dropbox for an off-site copy.
     A folder the server creates is readable only by you; an existing one
     keeps its own permissions.
   - `BACKUP_RECIPIENTS`: the public key from step 1. Several keys, separated
     by commas, are allowed; any one of them can then restore.

   Optional:
   - `BACKUP_SCHEDULE`: when backups run, as a cron expression. Default
     `0 3 * * *`, daily at 03:00.
   - `BACKUP_TIMEZONE`: the schedule's time zone, an IANA name such as
     `America/New_York`. Default: the server's own, which is **UTC in the
     Docker image**, so `0 3 * * *` there means 03:00 UTC. For 03:00 where
     you live, set both, for example `BACKUP_SCHEDULE=0 3 * * *` and
     `BACKUP_TIMEZONE=Europe/Berlin`. The server logs the zone it uses at
     start (`Backups scheduled: 0 3 * * * in time zone Europe/Berlin`) and
     with each run.
   - `BACKUP_BEFORE_MIGRATIONS=off`: upgrade without the backup before
     migrations (below). Leave it on.

5. Restart the server. It makes its first backup at once, then on the
   schedule. Check it (next sections), then run the
   [drill](#the-restore-drill).

With neither set, backups are [on by default](#on-by-default): the default
folder, and the key from the app. With only `BACKUP_DIR` set, the key comes
from the app; with only `BACKUP_RECIPIENTS`, backups go to the default
folder. `BACKUP=off` turns them off.

## On by default

Backups are on unless you turn them off (M2.1). A server with no backup
settings at all keeps them in `<data folder>/backups`, a folder only you can
read, and waits for a backup key. Until there is one, nothing can be
encrypted, so nothing is backed up. The server owner gets a
`backup.attention` alert ("not set up"), and `/health` says
`"status": "attention"` (only the owner sees why).

**Set the key in the app.** In Settings → Data → Server backups, the server
owner chooses _Make a backup key_.

- The app makes the key pair itself and shows the key file once, in the same
  format as `backup:keygen`, `# public key:` line included. Copy it or
  download it, and save it in your password manager and on paper.
- After you tick _I saved this key somewhere other than this server_ and
  choose _Turn on backups_, the app sends the server **only the public key**.
  The private key never reaches the server, the network or a log. The app
  keeps no copy once the step closes; the browser frees it as it frees any
  page text.
- Settings then shows the public key the server stored (`age1…`). **Check it
  matches the `# public key:` line in your saved key.** If it doesn't, the
  key was changed on its way to the server: make a new key (below).
- The first backup runs at once, then nightly.

**Make a new backup key** (Settings → Server backups, owner only) replaces
the key, for a lost key file or a mismatch. It asks first and says why:
backups made until then still need the old private key, so keep it. The new
key opens only the backups made after it is saved. The server accepts a
replacement only when the app asks for one (`replace`), so a second window
or a double click cannot overwrite a key silently. Each change logs a line
with the time and the owner's user id, never key material:

```text
Backup key changed at 2026-12-01T09:30:00.000Z by the server owner (user <id>). Backups made before then still need the old key.
```

and, with alerts on, puts an info alert in the owner's inbox: _Backup key
changed. Keep your old key: backups made before <date> need it._

The app makes keys only in a secure context: over HTTPS, at `localhost`, or
in the desktop app. The web app already needs one to start at all (browsers
give it `SharedArrayBuffer` only there), so over a plain-HTTP address, such as
a Tailscale address without HTTPS, you see its startup error, not Settings.
If the key step ever runs without a secure context, it says _Open Big Money
over HTTPS or in the desktop app to set up backups_ and makes nothing: a page
served over plain HTTP could be changed on its way to you to take the key.
You can also use `backup:keygen` on the server and set `BACKUP_RECIPIENTS`
instead.

**Same-disk backups.** A backup on the server's own disk covers a damaged
database or a bad upgrade, **not losing the disk**. Settings says so. For that, set `BACKUP_DIR` to an
external disk, or add an [off-site copy](#off-site-copy-optional).

**Turn them off** with _Turn off_ in Settings, or `BACKUP=off` in the
server's environment, which the app cannot override.

- Off means nothing new is backed up, and nothing is copied off-site either
  (a copy already queued finds them off and does nothing). Backups already
  made stay where they are, here and in the bucket.
- An open backup alert resolves. Settings says "Backups are off", and
  `/health` leaves `backups` out.
- With `BACKUP=off`, the server runs no backup job at all, as stock Actual.

**What the environment sets wins.** `BACKUP_DIR` replaces the default folder.
`BACKUP_RECIPIENTS` replaces the app's key, and Settings shows it read-only.
A setup with both, from before M2.1, behaves exactly as before. Only the
server owner (the account that set up the server) sees or changes these
settings.

**Upgrades without a key.** The backup before an upgrade needs a key. With
none yet, the server logs `Upgrading without a backup first: no backup key
is saved yet` and upgrades, rather than hold you on an old version with no
way to set one.

**Restoring onto the same data folder.** Restore leaves `<data
folder>/backups` alone, and so a `BACKUP_DIR` at the top of the data folder
(whatever its name), and the folder of the backup being restored. A target
that holds only these counts as empty, and `--replace` moves everything else
aside but not the backups. So you can restore from a backup inside the
folder you are restoring. A `BACKUP_DIR` deeper inside the data folder
(`<data>/server-files/backups`) would move aside with its parent, so
restore refuses it before changing anything; move it to the top of the data
folder or outside it. A backup never contains the backup folders: it holds
only the server's database, the budgets and `.migrate`.

## Scheduled backups

The server runs `backups.run`, a background job
([JOBS.md](JOBS.md)), on `BACKUP_SCHEDULE`, and once at start if it has
never made one. A failed run is retried twice, 5 and then up to 30 minutes
later; a missing or wrong public key is not retried. The job's error says
what went wrong without a path or a key, such as
`The backup could not be written (ENOSPC).`

**Pruning.** After each backup the server keeps the newest backup of each of
the 7 most recent days, 4 most recent ISO weeks (Monday to Sunday) and 12
most recent months that have one, and deletes the rest with their checksum
files. Days, weeks and months count in UTC, like the names, whatever
`BACKUP_TIMEZONE` says. Counting periods that have a backup, not calendar
periods back from today, means a server that was off for a while still
keeps its last backups. Only files named like our backups are ever deleted:
anything else in the folder is yours and stays. A failed deletion is retried
after the next backup. Deleted data stays in older backups until they are
pruned, up to 12 months. Also always kept:

- the 3 newest backups made before an upgrade (below), outside the periods;
- the backup just written;
- a backup whose name is dated more than a day in the future (a clock that
  was wrong): it takes no day's place, and is never deleted automatically.
  Delete it yourself once the clock is right.

**iCloud Drive and partial files.** iCloud may move a backup off the disk and
leave `.<name>.icloud` in its place. The server counts the placeholder as the
backup it stands for, and pruning deletes the placeholder (and the checksum
file's) like the backup. A run that stopped while writing leaves a hidden
`.<name>.partial`; each run first deletes ours that are more than a day old.

**Before migrations.** When an upgrade has migrations to apply, the server
backs up first, before anything touches the data, so every upgrade has a way
back. It logs `Backing up before upgrade…`, and the desktop app waits for as
long as the backup keeps making progress (the server reports the bytes it
has handled, at most every 10 seconds), then up to 30 seconds more for the
server to start. If that backup fails, the server does not start and says
why; fix the backup settings, or set `BACKUP_BEFORE_MIGRATIONS=off` to
upgrade without one. In the desktop app, a backup that fails, or makes no
progress for 5 minutes (a stalled network or synced folder), stops the
server and shows a startup-error screen: "The backup before upgrading
failed; see the server log." A server that stops before it has started, at
any point, ends the wait at once.

Its name is marked with the schema levels it goes between: the newest
migration applied before, and the newest the new version has, for example
`big-money-20261212T003000Z-pre-upgrade-1797330000000-1797400000000.tar.gz.age`.
(The server does not record which app version last ran, so the levels stand
in for versions; the backup's manifest lists every migration it holds.) The
3 newest of these are kept apart from the daily, weekly and monthly ones,
so the 03:00 run on upgrade day, or a `backup:now`, never replaces the last
backup before an upgrade. Older ones are deleted.

**`/health`** shows, with backups on:

```json
"backups": {
  "status": "ok",
  "lastSuccessAt": "2026-12-12T03:00:01.000Z",
  "lastFailureAt": null,
  "failing": false,
  "stale": false
}
```

`status` is `ok` or `attention`: attention when the latest attempt failed
(`failing`; a retry may still be due), no backup succeeded in the last 48
hours (`stale`), the off-site copy failed or skipped backups, or no key is
saved yet (then `status` is all it shows). With backups off, `backups` is
left out. The route is unauthenticated, so it shows only times and flags,
never a path, a key or a reason; the owner sees why in Settings and the
alert, and the reason is in the server log. It covers scheduled backups, not
`backup:now` or the backup before migrations.

**The alert.** Backup alerts need alerts enabled, and alerts are on when
the server has its vault key (`PLAID_ENCRYPTION_KEY`), with or without
Plaid: alerts are sealed with it. Then the server owner gets a `backup.attention`
alert ([ALERTS.md](ALERTS.md)) when a scheduled backup fails for good (an
action) or none has succeeded in 48 hours (a warning). It says what went
wrong in a fixed phrase, never a path, and resolves after the next
successful backup. Other people on the server do not see it. If the owner
has no personal profile yet, no alert is raised and the server log says so.

**Without alerts**, watch the server log and `/health`. Every failed run
logs one line, for example:

```text
Backup failed (backup.ENOSPC): The backup folder is full. It will be tried again.
Backup failed (backup.no-recipients): The backup key is missing or not valid. Fix the setting and restart the server.
```

## Off-site copy (optional)

A backup folder on the same Mac as the server is lost with that Mac. The
server can also copy every backup to a bucket at an S3-compatible provider.
We document Backblaze B2 (recommended: it keeps old versions and offers
object lock, so a compromised Mac cannot destroy what is already there; see
[Deletes in B2](#deletes-in-b2-and-other-versioned-buckets)) and Cloudflare
R2. Any
S3-compatible provider should work. Backups are encrypted before they leave
the server, so the provider holds only ciphertext.

**What it does.** The bucket mirrors `BACKUP_DIR`. After each backup is
written and sealed, the `backups.offsite` job uploads every kept backup the
bucket lacks, with its `.sha256`, and then deletes from the bucket what
retention no longer keeps. A backup counts as off-site only with its
`.sha256` beside it; one missing its `.sha256` gets it on the next run,
without the backup being sent again. Retention is the same 7, 4 and 12
periods plus the 3 newest pre-upgrade backups. What to prune is judged from
what the bucket holds, so a backup that never reached it (not on this disk,
or refused) cannot push out an older copy that did. The job also
runs once each time the server starts. That run uploads the backup made
before an upgrade, which the server makes before its job system starts. The
upload never holds up a backup, the server's start or an upgrade. Only files
named like our backups are touched; anything else in the bucket stays.

**Cost.** One backup of a typical household's data is tens of megabytes, and
retention keeps about 23 of them, so expect around 1 GB. Both providers
include 10 GB free. Beyond that, B2 costs about $6 per TB a month, and R2
about $15 per TB a month with no download fees. Check the providers' current
prices.

### Set it up

1. **Create a private bucket.**
   - **B2:** Buckets → Create a Bucket, with Files in Bucket set to _Private_.
     Optionally enable _Object Lock_ with a default retention of, say, 30
     days. **Set a lifecycle rule**: B2 keeps every version, and a delete
     only hides the current one (below), so without a rule pruned backups
     stay, and are billed, forever. Choose _Keep prior versions for this
     number of days_ with 30 (or the lock's period): a pruned backup can then
     still be recovered for 30 days, and is gone after. Note the bucket's
     _Endpoint_, such as
     `s3.us-west-004.backblazeb2.com`; its region is the part after `s3.`
     (`us-west-004`).
   - **R2:** R2 → Create bucket. The endpoint is
     `https://<account-id>.r2.cloudflarestorage.com`, and the region is
     `auto`.
2. **Create a key that can reach only that bucket.** It needs three
   permissions: upload (PutObject), download (GetObject) and list
   (ListBucket). Delete is optional. A key the bucket refuses a delete
   (403) cannot remove old backups. The job then logs
   `offsite.delete-denied`, leaves them in the bucket and still succeeds.
   Remove them yourself, or let a lifecycle rule do it.
   - **B2:** Application Keys → Add a New Application Key, restricted to the
     one bucket. In the web page, _Read and Write_ includes delete. For a key
     without `deleteFiles`, use the `b2` command-line tool with the
     capabilities `listBuckets`, `listFiles`, `readFiles` and `writeFiles`.
     Whether such a key's S3 delete hides the backup or is refused is not in
     B2's documentation (below); either way old versions keep their bytes
     until the lifecycle rule removes them.
   - **R2:** Manage R2 API Tokens → Create API token, with _Object Read &
     Write_ applied to the one bucket (it includes delete).

   Store the key ID and secret in your password manager. You will not see
   the secret again.

3. **Set the variables** where you start the server, alongside `BACKUP_DIR`:

   | Variable                      | Example                                  |
   | ----------------------------- | ---------------------------------------- |
   | `BACKUP_S3_ENDPOINT`          | `https://s3.us-west-004.backblazeb2.com` |
   | `BACKUP_S3_BUCKET`            | `my-big-money-backups`                   |
   | `BACKUP_S3_REGION`            | `us-west-004` (R2: `auto`)               |
   | `BACKUP_S3_ACCESS_KEY_ID`     | the key's ID                             |
   | `BACKUP_S3_SECRET_ACCESS_KEY` | the key's secret                         |

   Each variable can be given as a file instead: `BACKUP_S3_SECRET_ACCESS_KEY_FILE=/run/secrets/s3`
   reads it from a Docker or Podman secret. Setting both a variable and its
   `_FILE` is an error. The desktop app does not store these settings yet.

4. **Restart the server.** It checks these settings before it starts.
   - It refuses to start if any setting is missing, if the endpoint is not
     `https://` (plain `http://` is allowed only for `localhost`), or if a
     name is not valid. The message names the variable, never its value.
   - Once it is up, the log shows `Off-site copy uploaded: big-money-….age`.
5. **Run the check below** once, to prove you can restore from the bucket.

The secret never appears in `/health`, job errors, alerts or logs.

### Deletes in B2 and other versioned buckets

A versioned bucket deletes only the current version. B2 buckets always keep
versions: deleting a file by name through the S3 API deletes "only the most
recent version", and "older versions of the file continue to exist"
([B2 S3-compatible API](https://www.backblaze.com/apidocs/introduction-to-the-s3-compatible-api),
Differences from AWS S3). On S3 and R2 the same holds when versioning or
object lock is on.

So when the job prunes, the backup leaves the listing (`backup:list
--offsite` no longer shows it, and the log counts it as removed), but its
bytes stay until the bucket's lifecycle rule deletes the hidden version.
B2's _Keep prior versions for this number of days_ is the rule
`daysFromHidingToDeleting`
([B2 lifecycle rules](https://www.backblaze.com/docs/cloud-storage-lifecycle-rules)).

With object lock, a locked version cannot be deleted, by a key or by a
lifecycle rule, until its retention ends
([B2 Object Lock](https://www.backblaze.com/docs/cloud-storage-object-lock);
the lifecycle page says the deletion "does not occur" for a locked
version). That is the protection: a compromised server can hide backups
from the listing but cannot destroy them within the lock period. Recover
one from the B2 web page (show hidden files) or by unhiding it. If a locked
bucket answers the delete with 403, the job logs `offsite.delete-denied`
and leaves the backup listed.

The job never lists or deletes versions itself: what happens to old
versions is the bucket's rule, set once by you.

### When the copy fails

A failed upload leaves the local backup as it was. The job retries a failing
provider up to 4 times over about two hours, then the next backup tries
again. Each request has a one-hour limit, so a provider that stops answering
cannot hold the job forever. The log says, for example,
`Off-site copy failed (backup.offsite-503). The local backups are fine. It will be tried again.`
A key the bucket refuses (`backup.offsite-denied`) is not retried: fix the
key and restart.

**One backup the bucket refuses** does not stop the others. A backup over
the single-upload limit (5 GiB) is refused before it is sent
(`backup.offsite-too-large`). A backup damaged on this disk since it was
written no longer matches its `.sha256`, and the bucket refuses it
(`backup.offsite-400`); so do a provider's own limits. Each is skipped, the
log names it, and the run goes on and succeeds. If every upload the run
tried was refused, the bucket is the likelier cause, so the run fails with
that code instead. A refused key, throttling, a timeout or a server error
concern the whole bucket, and fail the run too.

Each upload carries Content-MD5 besides its signed SHA-256, so a bucket with
S3 object lock, which requires one, takes it.

- `/health`'s `backups` gains `offsite`: `lastSuccessAt`, `lastFailureAt`,
  `failing`, and `skipped`, how many backups the last run could not upload.
  The count is held in memory, so it is `null` (unknown) from each start
  until that start's run, which is queued at once, counts again; the alert
  stays as it was meanwhile.
- The owner's `backup.attention` alert ([ALERTS.md](ALERTS.md)) raises the
  `offsite` problem when the copy fails for good while local backups are
  fine, and `offsite-skipped` ("2 backups could not be uploaded off-site")
  when a run skipped some.
- Shutdown, or the job's own limit, stops a request in flight, so a retry
  never overlaps it. Requests never follow a redirect.

### The `.sha256` in the bucket is not the protection

Anyone who can write to the bucket can replace a backup and rewrite its
`.sha256` to match. The checksum file catches only a damaged download.

What proves a backup is the restore:

- age's authenticated decryption fails on any changed byte;
- every file is checked against the manifest inside the encryption;
- the backup history in your data folder lists each backup's checksum.

A tampered off-site backup fails at the restore, as the tests show.

### Restore from the bucket

```bash
yarn workspace @actual-app/sync-server backup:list --offsite
yarn workspace @actual-app/sync-server backup:restore latest --from-offsite --to /path/to/empty-data-folder --identity /path/to/key.txt --dry-run
```

With `--from-offsite`, the first argument is a backup's name from
`backup:list --offsite`, or `latest`. The restore command:

- reads the same `BACKUP_S3_…` variables;
- downloads the backup and its `.sha256` into a new private folder beside
  the `--to` folder, on the same disk, readable only by you (with a dry run
  and no `--to`, in this server's data folder). Not the system's temporary
  folder, which in a container may be memory too small for a backup;
- first removes `.big-money-offsite-*` folders left beside `--to` by a
  restore that was killed before it could clean up. Don't run two restores
  into sibling folders at once;
- refuses a download over 5 GiB, and a `.sha256` over 1 KiB, by stated size
  or as it arrives: nothing this server uploads is larger;
- goes on without a `.sha256` the bucket lacks, as a restore from a local
  file does, and prints a warning. The restore still checks the backup itself;
- restores exactly as from a local file, with every other option meaning the
  same, then deletes the download.

Only ciphertext is downloaded there; the decrypted data goes only to the
`--to` folder, as usual. Restoring on a new machine also needs the history
check: if that machine's data folder has no `backup-history.log`, pass
`--allow-unknown`
([Backups you did not make](#backups-you-did-not-make)).

**Check it once after setup.** Run the dry run above against your bucket. It
proves the key, the bucket and the backup key work together. We could test
the bucket code only against a local S3 stub, not against B2 or R2
themselves.

## Make a backup now

```bash
yarn workspace @actual-app/sync-server backup:now
```

Safe while the server runs. It writes `big-money-<UTC time>.tar.gz.age` and
`<name>.sha256` into `BACKUP_DIR`, both readable only by you, and prints the
name, size and checksum. The name holds only the time.

Check that a copy is intact, without any key (for example after copying it to
another disk):

```bash
cd "$BACKUP_DIR" && shasum -a 256 -c big-money-*.sha256
```

**What a storage provider sees** (iCloud, Dropbox, a later S3 target): file
names (times), sizes, when they change, and the checksum. Never budget names,
emails, amounts or keys.

Each backup's checksum goes into the server's
[backup history](#backups-you-did-not-make) before it is written to
`BACKUP_DIR`, so a backup that reached the folder is always one the server
knows, even if the server stopped right after writing it.

## Restore

The runbook for a lost or broken server. Stop the server first.

### 1. Recreate what the backup does not hold

| What                                                            | Where it comes from                                                                                          |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| The server code                                                 | This repository, at the version you ran or newer. Not older: a restore refuses a backup from a newer server. |
| `PLAID_ENCRYPTION_KEY`                                          | Your password manager or paper copy. The same key the server had, not a new one.                             |
| `PLAID_ENABLED`, `PLAID_ENV`, `PLAID_CLIENT_ID`, `PLAID_SECRET` | The client ID and secret from the [Plaid Dashboard](https://dashboard.plaid.com/); see [PLAID.md](PLAID.md). |
| `BACKUP_DIR`, `BACKUP_RECIPIENTS`                               | Your choice of folder; the public key is the `# public key:` line saved with the backup key.                 |
| `ACTUAL_*` settings and `config.json`, if you used them         | Your own deployment notes (port, HTTPS certificate paths, data folder).                                      |
| The backup key                                                  | Your password manager or paper copy.                                                                         |

Connector secrets for GoCardless, SimpleFIN and the others are in the backup
(sealed by the vault key); they need nothing more.

### 2. Check the backup (dry run)

```bash
PLAID_ENCRYPTION_KEY=… yarn workspace @actual-app/sync-server backup:restore \
  /path/to/big-money-….tar.gz.age --dry-run
```

It asks for the backup key (paste it; nothing is shown), then decrypts into a
private temporary folder and checks, in order:

- the checksum file beside the backup;
- every entry in the archive: regular files on the paths a backup uses, each
  once. A link, an absolute path, a `..` path or a repeated entry refuses the
  whole backup;
- that the entries are exactly the manifest's files at the manifest's sizes,
  before any of them is written, so a backup cannot fill the disk past what
  its manifest declares;
- every file's checksum, and the databases' integrity;
- that this server version knows every migration in it;
- that the vault key opens the sealed data;
- whether this server's [backup history](#backups-you-did-not-make) records
  it.

It prints what the backup holds, when and on which machine it was made, and
removes the temporary folder. Set the vault key in the
environment as the server would have it; a backup with sealed data and no key
is refused.

`--identity <file>` reads the backup key from a file instead of asking. Prefer
the prompt: a key file on disk is one more copy to delete.

### 3. Restore

```bash
PLAID_ENCRYPTION_KEY=… yarn workspace @actual-app/sync-server backup:restore \
  /path/to/big-money-….tar.gz.age --to /path/to/data
```

The same checks, then the data is written into `--to`, which must be empty or
missing. Restored folders are 0700 and files 0600.

**Layout.** Restore always writes the server's default layout inside `--to`
(`server-files/`, `user-files/`, `.migrate`), whatever `ACTUAL_SERVER_FILES`
and `ACTUAL_USER_FILES` say; it prints a note when they are set. Start the
restored server with `ACTUAL_DATA_DIR` pointing at the folder and those two
unset. (Backups do read a custom layout.)

**Stop the server first.** A running server holds an exclusive SQLite lock
on `<data folder>/.server.lock.sqlite` for as long as it runs. The operating
system releases it however the server ends (stopped, killed or crashed), so
there is never a stale lock to delete. Restore takes the same lock and holds
it for its whole run: it refuses with "Stop the server first" while a server
holds it, and a server cannot start while a restore runs. A dry run takes no
lock. A server started on a held folder logs `Waiting for another Big Money
server, or a restore, to stop using <folder>…` and waits up to 30 seconds
(the desktop app restarts its server at once while the old one finishes its
jobs; the desktop app itself waits 60 seconds for its server to start), then
exits saying another server or a restore is using the folder. A server that
cannot create the lock file at all exits with `Can't create or lock
<folder>/.server.lock.sqlite (…). Is the data folder <folder> writable, and
on a local disk?`, so a container restarting in a loop says why.

**Keep the data folder on a local disk.** SQLite's locks are unreliable on
network or synced file systems (NFS, SMB, iCloud Drive), so two servers there
could both think they own the folder. Never run two containers on one data
volume either. The backup folder may be anywhere.

- `--replace`: restore over a folder that has data. Its old contents are
  **moved** into `<folder>/.before-restore-<time>/`, never deleted, and
  **never pruned automatically**: remove it yourself once the restored server
  works. The folder itself is never renamed, so this works when it is a mount
  point (Docker's `/data`). The backup folders stay where they are
  ([restoring onto the same data folder](#on-by-default)).
- `--without-vault-key`: restore a backup with sealed data when the vault key
  is lost. Sealed bank data stays unreadable; you link banks again.
- `--allow-unknown`: restore a backup this server's history does not record,
  after you confirm it (next section). Needed after losing the server, whose
  history went with it.

Each refusal prints what to do. Every step that can fail runs on a private
copy staged inside `--to` first (so every move stays on one disk); the old
contents are touched only by the final swap. If that swap fails, everything
is moved back and the message says nothing changed. If moving back fails too,
the message says where your old data is (`<folder>/.before-restore-<time>/`)
so you can move its contents back yourself. A folder the restore created is
removed again if the restore fails.

### Backups you did not make

Anyone with the **public** key can make a valid backup and its checksum file:
the public key is not secret, and the backup folder may be writable by more
than this server (an iCloud or Dropbox folder, a shared disk, or anyone who
gets into that account). A planted backup would replace every account,
password hash and session when restored. So:

- Each backup the server makes is recorded in `backup-history.log` in its
  data folder (checksum, name, time), never in the backup folder.
- Restore reads the history of the target folder and of the server it is
  configured for. A backup they do not list is refused, with the creation
  time and machine name its manifest claims, unless you pass
  `--allow-unknown`; then you are shown those again and must type `restore`.
  To confirm from a script, pipe it in:
  `echo restore | yarn workspace @actual-app/sync-server backup:restore … --allow-unknown`.
  Anything else, or the end of input (a closed or empty pipe), is a no.
  A last line without a newline counts (`printf restore | …`).
- After losing the server, its history is gone, so every restore needs
  `--allow-unknown`. Before confirming, check that the time and machine match
  a backup you expect, and that the file came from your own disk. The
  manifest's claims are written by whoever made the file: they help you spot
  a stranger's backup, not prove one is yours.
- `--replace` keeps the old folder's history in the restored one.

### 4. Start the server

Start it as usual with `ACTUAL_DATA_DIR` set to the restored folder. Migrations
added since the backup run on start, as after any upgrade. What comes back as
it was at the backup:

- **Sessions:** devices signed in then stay signed in.
- **Jobs:** a job running during the backup is recovered and retried.
- **Plaid:** connections and their sync position. The next refresh fetches
  again from there; imports are matched by ID, so nothing is duplicated. A
  connection removed after the backup comes back and asks to reconnect;
  remove it again.
- **Budgets:** as last uploaded. A device with newer changes sends them on
  its next sync.
- **Deleted data:** anything deleted after a backup is still in that backup
  until it is removed.

## The restore drill

Run it after setup, after changing either key, and every few months. It proves
the keys you stored open your backups.

1. `backup:now`.
2. `backup:restore <newest backup> --dry-run`, with the backup key from your
   password manager and the vault key from its entry. It should not warn that
   the backup is unrecorded.
3. Check the counts it prints (accounts, budgets, bank connections) against
   what you expect.
4. Once, after setup: open the newest backup with the standard `age` tool,
   to prove you could restore without this code (install `age` from
   <https://age-encryption.org>, for example `brew install age`). Paste the
   private key into a file only for this, and delete it afterwards:

   ```bash
   age -d -i key.txt "$BACKUP_DIR"/big-money-….tar.gz.age | tar tzv
   rm key.txt
   ```

   It lists `manifest.json`, `server-files/account.sqlite`, your budget files
   and `.migrate`.

For a full drill, restore with `--to` into a new empty folder, start a second
server on it with another port (`ACTUAL_DATA_DIR=<folder> ACTUAL_PORT=5007`),
sign in, open a budget, then stop it and delete the folder.

The automated drill (`src/backups/backups.test.ts`, run in CI) seeds a server
with an account, a budget and its sync messages, a Plaid connection with a
sealed placeholder token and sealed financial rows, then backs up, wipes,
restores and uses it, including after a simulated upgrade. It also checks each
refusal: a wrong backup key, a wrong or missing vault key, a cut-short
archive, a manifest whose checksum does not match, a non-empty target, a
backup from a newer version, a running server, an unrecorded or planted
backup, and archives with `..` or absolute paths, links, repeated entries,
entries the manifest does not list, or entries larger than it says. A
failure injected at each step of `--replace` leaves the old data in place.

## Without Big Money's code

A backup is a standard [age](https://age-encryption.org) file holding a
gzipped tar. With the backup key in `key.txt`:

```bash
age -d -i key.txt big-money-….tar.gz.age | tar xz
```

`manifest.json` lists each file's size and SHA-256.

## Changing the backup key

1. `backup:keygen` a new key and store it as in setup.
2. Set `BACKUP_RECIPIENTS` to the new public key. Backups from now on open
   only with the new key.
3. Keep the old private key until every backup made with it is gone. Each
   backup opens only with the key current when it was made.

Changing the vault key (re-sealing everything) is not supported yet; it is
planned with data export and deletion (W8.3).
