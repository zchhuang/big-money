# 2026-12-12 — W8.2 M2.1: backups on by default, key made in the app (`claude/w8-2-m2-1-backups-default`)

- **Scope/branch:** `claude/w8-2-m2-1-backups-default`, from M3's head
  4bfdd82c4 (#106, not merged yet). The owner asked for backups on by
  default with a way to turn them off. Built to the coordinator's six
  conditions on the approved plan.
- **Dependency:** `age-encryption` 0.3.1 (already the server's) added to
  `@actual-app/web` as a pinned devDependency, bundled into the app.
- **Server** (`packages/sync-server/src/backups/`):
  - `settings.ts` + migration `1797600000000-backup-settings`: a one-row
    `backup_settings` table (owner's on/off switch and the **public** key).
    `resolveBackupSetup` gives `off` / `no-key` / `on`. `BACKUP=off`,
    `BACKUP_DIR` and `BACKUP_RECIPIENTS` win over stored values. The folder
    defaults to `<dataDir>/backups` (0700).
  - `router.ts`: `/backups` `GET /settings`, `POST /key`, `POST /enabled`,
    session plus server-owner only (403 `not-owner`). A private key is
    refused and never echoed. 409 when the environment decides.
  - The job and the pre-upgrade backup read the setup on each run. No key
    means no backup and a log line, and an upgrade goes ahead. A change
    reschedules or unschedules the job and re-evaluates the owner's alerts.
  - `backup.attention`: `no-key` raises an `action` alert. Off resolves it,
    with the subject kept. The alert model has no resolution reason, so the
    resolved hint is the neutral "Backups no longer need attention".
  - `/health` `backups` always present: `state`, plus `sameDiskOnly` and a
    note when on the default folder without an off-site copy (narrowed by
    the review fixes below).
  - Restore keeps `backups/` out of the emptiness check and the `--replace`
    swap. A backup never contains it (its manifest is tested).
- **App:** Settings → Data → Server backups (owner only). Its key step makes
  an X25519 age key pair in the page, shows the file once (with the
  `# public key:` line), copies or downloads it, and posts only the
  recipient after a "saved it elsewhere" checkbox. Settings then shows the
  stored public key, with text that it must match the saved file.
- **Secure contexts:** age's key derivation uses `crypto.subtle`, missing
  over plain HTTP, and the step refuses on `!isSecureContext` anyway. In the
  real build over a LAN `http://` address, the whole web app already stops
  at its SharedArrayBuffer error, so the refusal is reachable only in a
  unit test.
- **Tests:** router (owner, non-owner admin 403, anonymous 401, nothing
  stored on denial, env locks), settings, health, startup (no-key log, a
  stored key backs up into `<data>/backups` with no `backups` paths in the
  manifest), restore over a target holding only `backups/`, alert source
  (no-key, off resolves), background jobs end to end. App: key round-trip
  (encrypt and decrypt with the generated pair), insecure refusal, and the
  settings row. The restore test was mutation-checked by removing the
  exclusion.
- **Verified by hand:** built server with no backup env: `/health`
  `no-key` and both log lines. In the app, made a key, saved it, and the
  first backup appeared at once in `<data>/backups`. Screenshots in
  `docs/pr-evidence/w8-2-backups-default/` (Normal and Late, 1280 and 375,
  throwaway key, secret line masked). The mobile settings VRT was
  regenerated in docker (3 images).
- **Review fixes (same PR, coordinator's review of fec2cde58):**
  - Off stops the off-site copy: not queued at start, and a run already
    queued does nothing (`isOff`).
  - Replacing the key: `POST /key` needs `replace: true` once a key is
    stored (409 `key-exists`); the change is logged (time, owner's user id,
    no key) and kept in `backup_settings.key_changed_at`, which raises a
    `backup.key-changed` info event for the owner. Settings has an
    owner-only "Make a new backup key" with a confirm that old backups need
    the old key.
  - Colour: "not set up" and the insecure-context message use Bullion
    (`theme.brand`), not the undecided warning colour. Screenshots and the
    mobile settings VRT retaken.
  - Alerts run whenever the vault key is set, Plaid or not
    (`alerts/vault-key.ts`), so backup alerts no longer need Plaid.
  - Restore keeps a `BACKUP_DIR` at the top of the data folder (and the
    archive's own folder) out of `--replace`, and refuses one deeper inside
    (`backups-inside-data`).
  - App: a failed key generation says so and offers "Try again"; server
    reason codes read as sentences.
  - `/health`: `backups` left out when off; `status` is `ok` or
    `attention`, never `no-key`; the same-disk note is Settings' only.
  - Each has a test that fails with the fix reverted (checked by mutation).
- **Merge review fix:** the key-changed event is reported only within the
  event window (7 days from the change). Before, every evaluation reported
  it, so after expiry (7 days) and purge (30 more) it opened again, every
  ~37 days. A test sweeps daily for 120 days: open, resolved, gone, never
  open again; it shows the loop with the window check removed.
- **Not done:** no stored resolution reason (`turned-off`). The desktop app
  path (Electron `app://` is a secure context) is not exercised.
