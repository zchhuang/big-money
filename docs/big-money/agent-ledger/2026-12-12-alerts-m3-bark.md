# 2026-12-12 — W10 M3: phone delivery through Bark (`claude/alerts-m3-bark`)

- **Scope/branch:** `claude/alerts-m3-bark`, from main aaebc1dae (#103
  merged). Plan `plans/alerts.md` M3 (Bark spike), approved by the
  coordinator with seven adjustments; the owner chose details on the lock
  screen by default, with Bark encryption on.
- **Changes:**
  - **Server** (`alerts/delivery/`): `bark.ts` (AES-256-GCM as Bark's app
    decrypts it, the request, outcome classes, push URL parsing),
    `quiet-hours.ts`, `messages.ts` (detailed and generic text, the tap URL
    by id), `repository.ts` (sealed channel config, the delivery log),
    `service.ts` (channels, test push, fan-out, suppression, expiry,
    collapse above 3, 10 an hour), `jobs.ts` (`alerts.deliver`),
    `router.ts` (`/alerts/channels`). `channel.push_stopped` source and
    alert type. Evaluation hands surfaced alerts to delivery. Person
    settings gain quiet hours and lock screen. Migration
    `1797700000000-alert-delivery`.
  - **Client:** loot-core channel handlers and types; Settings → General →
    Phone notifications (add, key once with Bark's steps, test push, last
    delivery, quiet hours, lock screen); the inbox marks the alert a push
    opened (`?alert=id`) and sends a stopped phone to Settings.
  - **Docs:** ALERTS.md (Channels, Phone delivery with Bark source
    citations, the owner's check list), L029, plans/alerts.md progress,
    ROADMAP, a release note.
  - **After the review of #109:** rows claimed atomically before sending
    (`sending`, claim id, stale after 5 minutes), with the cap checked in
    the claim and counting what is in flight; quiet hours checked again at
    send time and computed on the person's wall clock; membership and
    `users.enabled` checked at send time; `channel.push_stopped` only for
    the phone's owner (inbox and push); another Bark server for the server
    owner only, path prefix kept; Bark citations pinned to a commit with
    line numbers and its documented example as a test.
  - **After the second review (2026-12-15):** another Bark server is gated
    on owning the server (`users.owner`), not on the ADMIN role, and checked
    again at every send (`BARK_SERVER_OWNER_ONLY`); results are written only
    by the run whose claim holds the row; the 16-byte GCM tag has a test.
    After merging #107, #110 and #113: phone routes and the stopped-phone
    alert follow the vault key, not Plaid, as alerts now do.
- **Checks:** see the PR. Red under deliberate breaks before the final
  run: no auth tag on the ciphertext; suppression removed; collapse
  removed; the cap raised; quiet hours ignored; channels not scoped to
  their person; the inbox focus dropped; the timezone not saved with quiet
  hours. After review: no claim; in-flight not counted; quiet hours not
  rechecked; the old local-minute quiet hours (both DST cases); membership
  unchecked; the stopped alert fanned out or listed to all; another server
  for anyone; the path prefix dropped; stale claims never released.
- **Remaining:** M4.3 (the full settings screen), M4.4 (`summary.daily`),
  M5. Not exercised on a real iPhone; the owner's check list covers it.
