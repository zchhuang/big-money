# 2026-12-16 — Start after a power cut, and reconnect (recover-after-outage)

- **Task:** the owner asked that updates and outages never cost saved data. The
  second and third storage fixes, on `claude/recover-after-outage`.
- **Server:** `.migrate` is replaced whole and flushed (`createMigrationStore`),
  and a damaged one is named instead of taken for a new server's. An empty
  `group-*.sqlite` gets its tables. Startup clears the `.tmp` files of uploads
  that were killed.
- **App:** a sync that cannot reach the server is tried again after 5 s, then
  less often, up to every minute (L049).
- **Checks:** in the PR.
- **Not verified:** a real power cut.
- **Left:** a server killed between a migration and its record still does not
  start, since most migrations cannot run twice. The owner's update tool covers
  it: it puts back the data from before the update.
