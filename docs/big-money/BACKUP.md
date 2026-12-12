# Backup and Restore

W8.2 (plan: [plans/w8-2-backup.md](../../plans/w8-2-backup.md)). The sync
server writes an encrypted copy of everything it holds to a folder you choose,
and restores it onto an empty data folder with one command. Code:
`packages/sync-server/src/backups/`.

**Status (M1):** backups on demand (`backup:now`) and restore. Scheduled
backups, pruning, a `/health` status and an alert for a failed or missing
backup are M2. An off-site S3-compatible target is M3.

## What a backup holds

| In the backup                                                                                                                                    | Not in the backup                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------ |
| `server-files/account.sqlite`: accounts, sessions, budgets list, profiles, Plaid connections, financial records, connector secrets, jobs, alerts | The **vault key** (`PLAID_ENCRYPTION_KEY`) |
| `user-files/`: every budget file and its sync messages                                                                                           | `config.json` and `.env` files             |
| `.migrate`: which migrations ran                                                                                                                 | The **backup private key**                 |

Sealed values (Plaid tokens, connector secrets, financial payloads) stay
sealed with the vault key inside the backup. Everything else in
`account.sqlite`, and every budget unless you turned on Actual's own
encryption, is plain, which is why the whole backup is encrypted.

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

Run from the repository root.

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

5. Make a backup and check it (next sections), then run the
   [drill](#the-restore-drill).

## Make a backup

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
private temporary folder, checks the checksum file, every file against the
manifest, the database integrity, that this server version knows every
migration in it, and that the vault key opens the sealed data. It prints what
the backup holds and removes the temporary folder. Set the vault key in the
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
missing. Restored folders are 0700 and files 0600. The layout is the server's
default (`server-files/`, `user-files/`, `.migrate`), so point
`ACTUAL_DATA_DIR` at the folder and leave `ACTUAL_SERVER_FILES` and
`ACTUAL_USER_FILES` unset.

- `--replace`: restore over a folder that has data. The old folder is
  **moved** to `<folder>.before-restore-<time>`, never deleted, and **never
  pruned automatically**: remove it yourself once the restored server works.
- `--without-vault-key`: restore a backup with sealed data when the vault key
  is lost. Sealed bank data stays unreadable; you link banks again.

Each refusal prints what to do; nothing is written to `--to` when a check
fails.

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
   password manager and the vault key from its entry.
3. Check the counts it prints (accounts, budgets, bank connections) against
   what you expect.

For a full drill, restore with `--to` into a new empty folder, start a second
server on it with another port (`ACTUAL_DATA_DIR=<folder> ACTUAL_PORT=5007`),
sign in, open a budget, then stop it and delete the folder.

The automated drill (`src/backups/backups.test.ts`, run in CI) seeds a server
with an account, a budget and its sync messages, a Plaid connection with a
sealed placeholder token and sealed financial rows, then backs up, wipes,
restores and uses it, including after a simulated upgrade. It also checks each
refusal: a wrong backup key, a wrong or missing vault key, a cut-short
archive, a manifest whose checksum does not match, a non-empty target, and a
backup from a newer version.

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
