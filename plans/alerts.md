---
slug: alerts
status: approved
created: 2026-12-12
---

# W10: Alerts and notifications

## Purpose

The owner has no way to learn that something needs them without opening the
app: a bank login expired three days ago, a large charge posted, a checking
account is about to run dry. A gap analysis against Copilot Money ranked
"alerts and daily summary" third. When this workstream is done, the owner's
own server evaluates alert rules on a schedule and after every bank refresh,
keeps every alert in an in-app inbox, and pushes the ones the owner chose to
their phone's lock screen, saying no more than the owner allowed.

## Requirements

- From the coordinator (2026-12-12): a **general framework**, not one-off
  alerts: sources, an alert model (type, severity, dedupe key, payload with
  no secrets), per-type preferences (on/off, threshold, channel, quiet hours,
  digest or immediate), pluggable channels, a delivery log with retry and
  dedupe, and an in-app inbox as the baseline channel.
- Delivery to the owner's **phone**, from the owner's own self-hosted server
  (a long-running server they control, reachable from the phone).
- 2–4 first alert types that run on data that exists today.
- Milestones as separate, reviewable PRs, each with tests that fail first.
- Standing rules: no secrets or real financial data in code, tests, docs,
  PRs or screenshots; `theme.*` tokens and Night Shift for any UI.

## Where it fits in the roadmap

The roadmap has no alerts workstream. W4 owns "renewal/price alerts" for
subscriptions, and W7.1 mentions "the phone alert above the review queue",
but there is no shared mechanism. Proposed:

**W10. Alerts and Notifications** (new, G2-adjacent)

- **W10.1 — Framework and inbox:** alert model, store, evaluation job, in-app
  inbox, first server-side sources.
- **W10.2 — Phone delivery:** Web Push channel, lock-screen content policy,
  delivery log, quiet hours.
- **W10.3 — Preferences and more sources:** per-type settings UI, daily
  summary, generic webhook channel.
- **W10.4 — Budget-side sources (later):** overspent categories, new
  held-back changes, bills due (waits on W4.2).

**Dependencies:** W8.1 jobs (done), W6.1 profiles (done), W1.1 connection
health (done), W2 balances and transactions (done for Plaid). W10.2 needs
the self-hosted-server migration (in progress in a parallel session) to
leave the app served over **HTTPS with a certificate the phone trusts**: Web
Push and service workers do not work over plain HTTP. W4 later emits its
renewal and bill alerts through W10 instead of building its own.

## What exists today

Checked in the code on 2026-12-12:

- **Jobs** (`packages/sync-server/src/jobs/`, JOBS.md): persisted queue,
  per-key coalescing, retries with backoff, cron schedules with timezones,
  owner kinds `profile` / `user` / `system`, error codes without provider
  text. This is the scheduler, the retry engine, and the dedupe of in-flight
  work: alerts add no timers of their own.
- **Connection health** (`connectors/health.ts`): `connectionHealth()` is a
  pure function of the refresh job's status plus the provider's own action
  (`reauthorize_soon` from a Plaid webhook), returning `action_needed`,
  `stale`, `retrying`, etc. A ready-made condition source.
- **Refresh** (`connectors/refresh.ts`): `connectors.refresh` job per
  profile and connection; after `connector.collect()` succeeds new
  observations, transactions and balances are in the financial store.
- **Financial store** (`financial/store.ts`): canonical transactions (a
  posted transaction keeps its pending predecessor's canonical ID, so one ID
  per real charge), `financial_account_balances`, matched transfers (L016).
  Payloads are sealed with the vault.
- **Profiles** (`profiles/`): a profile owns bank data; `profile_members`
  says which users see it. Users are independent today (W6.2 deferred).
- **PWA**: `vite.config.mts` uses `VitePWA` in `generateSW` mode
  (`registerType: 'prompt'`), `public/site.webmanifest` exists, and
  `browser-preload.js` registers the worker outside dev. No push handler.
  Electron builds have no service worker.
- **In-app toasts**: Actual's `notifications` slice is transient UI, not an
  inbox. Not reusable as storage; reusable for "new alert" toasts.
- **Budget-side facts live in the budget file**, not on the server: the
  held list (`financial-held-review` in loot-core) and category balances are
  computed in the client from the budget. The server keeps the budget only
  as sync messages (possibly end-to-end encrypted), so it cannot evaluate
  "overspent" or "new held rows" by itself. This is why W10.4 is separate.

## Approaches considered

1. **Server-side alerts module on the job framework (recommended).** A new
   `src/alerts/` module in the sync server. Sources run as jobs (after each
   refresh, and on cron), raise alerts into SQLite, and a delivery job fans
   each alert out to the user's channels. The inbox is an authenticated
   route plus a loot-core handler. _Buys:_ alerts fire with no device open;
   retries, dedupe and restart-safety come from jobs; one place to add W4's
   alerts later. _Costs:_ new tables, a module, one push dependency; can't
   see budget-only facts without W10.4.
2. **Client-side evaluation in loot-core.** Rules run in the app after each
   sync and show local notifications. _Buys:_ sees the budget (overspent,
   held rows) for free. _Costs:_ nothing fires unless the app is open, which
   defeats "tell my phone"; each device evaluates separately and duplicates.
   Rejected as the core; kept as the W10.4 path where a client _reports_
   budget-side conditions to the server inbox.
3. **External notifier glued on.** A cron script using the CLI/API that
   posts to ntfy or Apprise. _Buys:_ least code. _Costs:_ no inbox, no
   preferences, no dedupe or delivery log, another moving part to run, and
   amounts go to a third party in plain text. Rejected; a generic webhook
   channel inside approach 1 gives the same reach.

## Framework shape (approach 1)

### Module layout (`packages/sync-server/src/alerts/`)

| File                    | Owns                                                                                                                     |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `models.ts`             | `AlertType`, `Severity`, `Alert`, `AlertPreference`, `Channel`, `Delivery`; the type registry contract                   |
| `schema.ts` + migration | Tables below                                                                                                             |
| `repository.ts`         | Scoped SQL; sealing/opening payloads with the vault; atomic raise-or-touch                                               |
| `service.ts`            | Raise / resolve / read / dismiss; preference resolution; fan-out to deliveries; quiet-hours and digest timing            |
| `sources/*.ts`          | One file per source: a pure `evaluate(facts, prefs) → AlertDraft[]` and a thin reader that gathers `facts` from stores   |
| `render.ts`             | Pure: alert + detail policy → notification title/body (generic or detailed) and the inbox text                           |
| `channels/*.ts`         | Adapters: `inbox` (implicit), `webpush`, later `webhook`. Each: `send(endpoint, message, signal) → result`, `classify()` |
| `jobs.ts`               | `alerts.evaluate`, `alerts.deliver`, `alerts.digest` job definitions                                                     |
| `router.ts`             | `/alerts` routes behind `validateSessionMiddleware` + `requireProfileMiddleware`                                         |
| `index.ts`              | Composition                                                                                                              |

loot-core gets handlers (`alerts-list`, `alerts-read`, `alerts-dismiss`,
`alerts-prefs-get/set`, `alerts-push-subscribe/unsubscribe`) beside the
`financial/app.ts` handlers; desktop-client gets the inbox and settings.

### Alert model

```ts
type AlertSeverity = 'info' | 'warning' | 'action'; // 'action' = you must do something
type AlertKind = 'event' | 'condition';
// event: happens once (a large transaction). Never re-raised.
// condition: true until it isn't (login expired, low balance).
//   Raising an open one only touches last_seen_at; resolving closes it;
//   raising again after resolve reopens it and notifies again.

type Alert = {
  id: string;
  profileId: string;
  type: string; // 'connection.attention', 'transaction.large', …
  severity: AlertSeverity;
  dedupeKey: string; // type-defined, IDs only: `${connectionId}`, `${transactionId}`
  state: 'open' | 'resolved';
  payload: AlertPayload; // typed per alert type; sealed at rest
  firstSeenAt: string;
  lastSeenAt: string;
  resolvedAt: string | null;
};
```

- **Payload rules.** IDs, account display name, amount in minor units with
  currency, merchant name, connection code/action. Never tokens, provider
  messages, account numbers. Sealed with the vault like other financial
  payloads, because it holds amounts and merchants.
- **Dedupe.** Unique `(profile_id, type, dedupe_key)`. Raise is an
  idempotent upsert, so a re-run evaluation (jobs may overlap after a lost
  lease) cannot double-raise. Event alerts additionally carry a per-source
  watermark (below) so old history is never alerted on.
- **Type registry.** Each type registers `{type, kind, severity,
  defaultPrefs, render, paramsSchema}`. Adding W4's `bill.due` later is a
  new registration, not a framework change.

### Sources and evaluation

- `alerts.evaluate` job, owner `{kind: 'profile'}`, key per profile, run
  with `rerunIfRunning` (so a refresh finishing mid-evaluation triggers one
  more pass). Enqueued:
  - by the refresh job after `collect()` succeeds **and** when it fails
    permanently (both change connection health);
  - by the Plaid webhook path when a provider action arrives;
  - by a cron schedule (hourly) as a backstop for `stale` and for
    conditions that resolve on their own.
- Each source reads its facts through existing stores (never raw SQL across
  modules) and returns drafts; the service upserts them and resolves open
  condition alerts the source no longer reports.
- **Watermark** per `(profile, source)`: event sources only consider
  transactions first seen after it. On first enable the watermark starts at
  "now", so turning alerts on never floods with history.

### Preferences

Per user, per profile, per type (rows exist only when changed; defaults come
from the registry):

| Field      | Meaning                                                               |
| ---------- | --------------------------------------------------------------------- |
| `enabled`  | Raise into the inbox at all                                           |
| `params`   | Type-specific: threshold in minor units + currency, accounts included |
| `channels` | Which of the user's endpoints get it (inbox always does)              |
| `mode`     | `immediate` or `digest`                                               |

Per user: `timezone`, `quiet_hours` (start/end, local), `digest_time`,
`lock_screen_detail` (`generic` | `detailed`). Quiet hours delay `warning`
and `info` pushes until the window ends; `action` alerts too unless the
owner opts `action` out of quiet hours (open question 4).

### Channels and the delivery log

- `channel_endpoints`: per user; `kind` (`webpush`, later `webhook`),
  a label ("iPhone"), config **sealed** (a push subscription's endpoint and
  keys are bearer-like), `last_success_at`, `failure_count`, `disabled_at`.
- `alert_deliveries`: one row per `(alert occurrence, endpoint)`; unique, so
  fan-out is idempotent. `state`: `queued | sent | failed | gone |
  suppressed` (suppressed = prefs or quiet hours said no; kept for the log).
  `attempts`, `last_error_code` (our code only), `sent_at`.
- Each delivery runs as an `alerts.deliver` job keyed by delivery ID: the
  job framework supplies retries, backoff and the attempt cap. `runAt` is
  the end of quiet hours when relevant. A `404/410` from a push service
  marks the endpoint `gone` and disables it (the phone unsubscribed).
- `alerts.digest`: a cron schedule per user at `digest_time` in their
  timezone; collects digest-mode alerts since the last digest into one
  push and one inbox entry.
- The **inbox** is not an endpoint: every raised alert is in it. Read and
  dismissed state is per user (`alert_user_state`), since a profile may
  later have more than one member.

### Storage (one migration)

`alerts`, `alert_user_state`, `alert_source_watermarks`, `alert_preferences`,
`alert_user_settings`, `channel_endpoints`, `alert_deliveries`. All scoped by
`profile_id` and/or `user_id`; deleting a profile calls `cancelOwner` and
deletes its alerts; deleting a user deletes their endpoints and prefs.
VAPID keys: one server key pair, generated on first use, private key sealed
in a server-level secret row (not a profile secret: it identifies the
server, not a connector). Never logged, never in `/health`.

## Phone delivery options

| Option                          | Owner setup                                                                                   | iOS                                                                               | Android                          | Cost                         | Who can read the content                                                                                                      |
| ------------------------------- | --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | -------------------------------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| **Web Push to the PWA**         | Server on HTTPS with a trusted cert; open the app on the phone, Add to Home Screen, tap Allow | 16.4+, **only** as a Home Screen app                                              | Chrome/Firefox, installed or not | Free                         | Nobody in transit: payload is end-to-end encrypted (RFC 8291). Apple/Google/Mozilla see endpoint, timing, size, sender origin |
| ntfy, self-hosted               | Run and expose another service; install the ntfy app; subscribe to a topic                    | Instant only via ntfy.sh's upstream relay (forwards a poll trigger, not the text) | Full, via its own connection     | Free                         | Plain text on your ntfy server; no end-to-end encryption                                                                      |
| ntfy.sh                         | Install the app, pick a hard-to-guess topic (reserved topics are paid)                        | Yes                                                                               | Yes                              | Free / paid tiers            | ntfy.sh operator sees full text; anyone who guesses the topic can read it                                                     |
| Pushover                        | Account + app; paste user key and an app token into Settings                                  | Yes                                                                               | Yes                              | ~US$5 per platform, one-time | Pushover sees full text, as do Apple/Google push services                                                                     |
| **Bark** (hosted `api.day.app`) | Install Bark (App Store), set an encryption key in it, paste its push URL into Big Money      | Yes, any iOS 15+ phone; no Home Screen install, no HTTPS on our server            | No (iOS only)                    | Free                         | With Bark's AES-GCM on: Bark's server and Apple see the device key, an opaque id, timing and size; the text only on the phone |
| Email                           | SMTP credentials (or a relay)                                                                 | Yes                                                                               | Yes                              | Free–cheap                   | Mail provider stores it indefinitely; slow and easily filtered. Fine for a digest, poor for "now"                             |
| Generic webhook (Apprise-style) | Paste a URL (Apprise API, Home Assistant, n8n, ntfy, Pushover, Telegram, …)                   | Depends on target                                                                 | Depends on target                | Depends                      | Whatever the target and its relays see                                                                                        |

**Recommendation: Web Push first (W10.2), a generic webhook second
(W10.3).** Web Push needs no account, no extra service and no money; it
reuses the PWA the app already ships; and it is the only option where the
push provider cannot read the notification. Its cost is setup friction on
iOS (Home Screen install, iOS 16.4+) and the hard requirement for HTTPS
with a certificate the phone trusts. The webhook covers anyone who prefers
ntfy, Pushover or Apprise without us maintaining an adapter per service,
and it defaults to generic text. Email is left out unless the owner wants
the digest in their mailbox (open question 3).

### Lock-screen content policy

- **Default `generic`:** the notification says what kind of thing happened
  and nothing financial: "A bank connection needs you", "A large
  transaction posted", "A balance is running low", "Your daily summary is
  ready". No amounts, merchants, account names or balances. Tapping opens
  the inbox, which requires being signed in.
- **Opt-in `detailed`** (per user, one switch): "$1,240.00 at Example
  Store, Checking". With Web Push this exposes the text only to whoever can
  see the phone (lock screen, notification history), because the payload is
  encrypted end to end. For the webhook channel the switch is per endpoint
  and the settings screen says plainly that the target service will see the
  amounts.
- The server always encrypts and sends the minimum the policy allows; the
  detailed text is never computed for a generic endpoint.

## First alert types

All four run on server data that exists today.

| Type                   | Kind      | Severity | Trigger                                                                                           | Default                      |
| ---------------------- | --------- | -------- | ------------------------------------------------------------------------------------------------- | ---------------------------- |
| `connection.attention` | condition | action   | `connectionHealth()` is `action_needed`, or `reauthorize_soon`, or `stale`; resolves when healthy | On, immediate                |
| `transaction.large`    | event     | info     | A new canonical transaction at or above the threshold, outflow; matched transfers excluded        | On, $500, immediate          |
| `balance.low`          | condition | warning  | A depository account's latest bank balance below its threshold; resolves above it                 | Off until a threshold is set |
| `summary.daily`        | digest    | info     | Cron at `digest_time`: new transactions count and outflow total, open alerts, connection states   | On, 8:00 local               |

Waiting on other work:

- **Budget category overspent** and **new held-back bank changes (W2.3):**
  computed from the budget file, which the server cannot read (W10.4: the
  app reports these conditions after it syncs; they fire only after a device
  has opened the budget).
- **Bills due / subscription renewal or price change:** W4.2.
- **Unusual spending, income arrived:** need rules beyond thresholds; later.

## Milestones

Each is its own PR from the latest `main`, with a release note, an
`agent-ledger/` entry, `docs/big-money/ALERTS.md` updated, and
`yarn typecheck`, `yarn lint:fix`, the package tests and `yarn test
--no-cache` run before opening.

### M1. Model, store, inbox route, first source (server only)

- Change: `src/alerts/` module, migration, type registry, `alerts.evaluate`
  job, the `connection.attention` source wired to the refresh job and the
  webhook, `/alerts` list/read/dismiss routes and loot-core handlers.
  ARCHITECTURE_LEDGER L023, ROADMAP W10, ALERTS.md.
- Acceptance: a refresh that fails with `ITEM_LOGIN_REQUIRED` raises one
  open alert; re-running raises no second one; a successful refresh resolves
  it; another profile's user cannot list it.
- Tests first (real SQLite, fake clock): raise is idempotent under two
  overlapping evaluations; condition reopen after resolve; owner scoping;
  payload sealed at rest (no amount text in the DB file); no provider
  message in any stored field. Each with a deliberate break shown red.
- No visual change.

### M2. In-app inbox UI

- Change: an Alerts entry in the top navigation (desktop) and tab bar
  (phone) with an unread count, an inbox page (open / resolved, read,
  dismiss, "Fix" linking to Bank Sync for connection alerts). Night Shift,
  `theme.*` tokens only; empty, loading and error states.
- Acceptance: on the demo budget with a fixture-backed server, the alert
  from M1 appears, marks read, dismisses, and links to the connection.
- Evidence: before/after screenshots, Normal and Late, 1280 and 375.

### M3. Web Push channel and delivery log

- Change: VAPID key generation, `channel_endpoints`, `alert_deliveries`,
  `alerts.deliver` job, `webpush` adapter, push handler in the service
  worker (VitePWA `importScripts` or `injectManifest`), "Turn on phone
  alerts" in Settings, the lock-screen policy, quiet hours.
- Acceptance: on a phone with the Home Screen app, a fixture
  `connection.attention` alert arrives as a generic notification; tapping
  it opens the alert's detail, also with the server unreachable. A 410 disables the endpoint. A failure retries and is
  logged with a code only.
- Tests first: fan-out idempotent per (alert, endpoint); quiet hours move
  `runAt`; generic render contains no digits or names from the payload;
  `gone` endpoints receive nothing; VAPID private key never in logs or
  `/health`. Adapter tested against a local stub push service.
- Needs: the server on HTTPS with a trusted cert (self-hosted migration).

#### M3 requirements from the owner's network (coordinator, 2026-12-12)

The server is reachable only over Tailscale, which is on only some of the
time on the phone. Pushes still arrive (they come through Apple's push
service, not the tailnet), but the server often cannot be reached when the
person taps one. So:

1. **Alert detail works offline.**
   - Each push carries the alert's full detail (the inbox view of that one
     alert: type, severity, payload, times). It is end-to-end encrypted in
     transit (RFC 8291), so the generic lock-screen policy is unaffected:
     the notification's own text is still generic unless the person opted in.
   - The service worker's `push` handler writes that detail to IndexedDB
     (`alerts-cache`, keyed by alert id, newest 200 kept, entries older than
     30 days dropped) before showing the notification. At rest it is
     protected only by the device's own encryption and the app's storage
     sandbox; the settings screen says so.
   - `notificationclick` opens `/inbox/:id`. That view reads the cached
     detail first and renders it without the server, with a line saying
     when it was received and that it may have changed since. When the
     server answers, it replaces the cached copy with the live alert.
   - Read state: tapping marks the cached copy read locally and queues the
     id; the queue is sent to `POST /alerts/read` the next time the app
     reaches the server, then cleared. A dismiss works the same way.
   - **App shell offline: checked 2026-12-12.** `vite.config.mts` uses
     VitePWA `generateSW` with `globPatterns` covering js, css, html, wasm
     and fonts, and `navigateFallback: '/index.html'`, so the shell already
     loads from the service worker cache with the server down, for any
     route not in `navigateFallbackDenylist` (`/inbox/:id` is not). What
     must change: `generateSW` has no `push` or `notificationclick` handler.
     Add them with `workbox.importScripts: ['/alerts-sw.js']` (a small
     hand-written worker script in `public/`), which keeps the generated
     precache, rather than moving to `injectManifest`. The page must not
     wait on a server call before it can render `/inbox/:id`; the M3 test
     loads that route with the network blocked. Dev builds register no
     service worker, so this is checked on a production build (`yarn
     build:browser` served by the sync server).
2. **Push that silently stops.**
   - A subscription can rotate while the phone cannot reach the server
     (`pushsubscriptionchange` cannot post the new endpoint). When a push
     service answers 404 or 410, the endpoint is marked `gone` and no
     longer used, and the server raises an inbox alert of a new type,
     `channel.push_stopped` (severity `action`, one per endpoint, condition
     kind): "Phone notifications stopped. Open the app on your phone to
     turn them back on." It resolves when that device subscribes again.
   - Whenever the app opens with notification permission granted, it gets
     the current subscription (`pushManager.getSubscription()`, creating
     one if missing) and posts it to the server. The server upserts by
     endpoint, so this is idempotent and also repairs a rotation it missed.
   - Settings shows, per device, when the last push was delivered (the push
     service accepted it) and, if it stopped, since when.

### M3 Bark spike (2026-12-12): proposed change to M3

The owner uses an **iPhone**, its Tailscale is often off, and they asked to
explore [Bark](https://github.com/Finb/Bark). Read from Bark's docs
(bark.day.app) and the source of the app and of bark-server (both MIT).
Nothing was installed on the phone. **Status: proposed; the coordinator
brings it to the owner.**

**How Bark delivers.**

- The phone app registers its APNs token with a Bark server
  (`POST /register`) and gets back a device key. The app shows the full push
  URL (`https://api.day.app/<key>`) to copy.
- A sender calls `POST <server>/push` (JSON). It can send `device_key`,
  `title`, `body`, `level`, `group`, `url`, `icon`, `sound`, `isArchive`,
  `id`, `ciphertext` and `iv`. The server relays to APNs with Bark's own
  certificate, which is built into the server.
- The server answers `{code, message}`:
  - 200 is sent;
  - 400 "failed to get device token" is an unknown key;
  - 500 "push failed: …" is an APNs refusal.
- **Self-hosted bark-server** (Docker `finab/bark-server`) uses the same
  built-in APNs key, but the phone must reach it to register. The app
  re-registers on launch and when the token changes, so with Tailscale
  often off a tailnet-only Bark server would lose registrations.
- **Hosted `api.day.app`** is reached by both sides over the public
  internet, so Tailscale does not matter. It is free, with no account. Its
  rules are an abuse ban (for example more than 1000 errors in 5 minutes)
  and guidance to self-host above 200 requests per second.
- Our server only needs outbound HTTPS to `api.day.app`. It already has
  outbound access for Plaid.

**Encryption.**

- Bark's end-to-end mode is AES with a 16/24/32-character ASCII key that
  is set in the app. We would use AES-256-GCM: a 12-character IV sent per
  push, and the ciphertext is the base64 of the ciphertext plus its tag.
- The app's notification extension decrypts the message and replaces the
  whole message with the decrypted fields. So `title`, `body`, `level`,
  `url`, `group` and `isArchive` all go inside the ciphertext, and `level`
  and `url` still apply. That is from the source, not the docs: confirm on
  the phone.
- Only `device_key`, `iv` and `id` stay in clear. `id` is the APNs collapse
  id, so it must be opaque: the alert occurrence's random UUID.
- With encryption on, Bark's server, its request log (it logs every request
  body) and Apple see the device key, the IV, the UUID, the ciphertext's
  size and the timing. With it off, they see all the text.
- The key is generated by Big Money (32 random characters), shown once to
  be typed or pasted into Bark, and stored sealed with the endpoint (vault,
  per user). It never goes in the repo, the logs, `/health` or the
  delivery log.

**Tapping a notification.**

- `url` opens through a Universal Link or Safari, not the Home Screen app.
  It needs the server, so with Tailscale off a tap on
  `https://<server>/inbox/<id>` fails to load.
- Bark keeps its own history (`isArchive`), stored decrypted in its app
  container. That history works offline. With the generic text it holds
  only "A bank connection needs you", which is fine for financial alerts.
- So with Bark, the detail behind a tap needs the server. Offline detail
  (M3 requirement 1) is only Bark's history. The detailed lock-screen
  opt-in would put the specifics there, and on the lock screen too.

**Interruption levels.**

| Severity | Bark `level`    | Notes                                         |
| -------- | --------------- | --------------------------------------------- |
| action   | `timeSensitive` | Comes through Focus                           |
| warning  | `active`        |                                               |
| info     | `passive`       | Digest, no sound                              |
| (none)   | `critical`      | Never used: it would ring through silent mode |

Quiet hours stay on our side. A delivery due in quiet hours gets
`runAt` = the end of quiet hours (Q4: nothing breaks through), so
`timeSensitive` only matters outside quiet hours, against the phone's own
Focus modes.

**Fit with the framework.**

- `channels/bark.ts` is a channel adapter beside `webpush`.
  - Endpoint config, sealed: the server (default `https://api.day.app`),
    the device key and the AES key.
  - One `alerts.deliver` job per (occurrence, endpoint).
  - `id` = the occurrence, so a changed alert replaces its notification
    instead of stacking. `group` is a constant.
- Classifying the server's answers:
  - 200: `sent`;
  - 400 "failed to get device token", or 500 with BadDeviceToken,
    Unregistered or 410: `gone`. The endpoint is disabled and
    `channel.push_stopped` is raised, as for Web Push;
  - 5xx, 405, 429 or a network error: retryable, with the framework's
    backoff;
  - anything else: a permanent failure with our code only.
- Settings has "Send a test" and shows the last delivery.
- **Tests:** a fake bark-server on localhost checks what it receives:
  - only `device_key`, `iv`, `id` and `ciphertext` on the wire;
  - no name, code, digits or URL in clear;
  - the message decrypts exactly as the app does;
  - a new IV on every push;
  - the wrong key fails;
  - each class of failure;
  - quiet hours move `runAt`;
  - the key is never in logs.

  No test in CI calls `api.day.app`. A prototype of the adapter and its
  fake-server test passed (4 tests, kept out of the repo). Whether it works
  with the real app is checked once on the owner's phone.

**Recommendation: Bark first, on hosted `api.day.app`, with end-to-end
encryption on and the generic text. Web Push becomes a later, optional
channel.**

- With an iPhone and Tailscale often off, Bark works with no HTTPS
  certificate on our server and no Home Screen install. Registration and
  delivery never touch the tailnet.
- Web Push would need a trusted HTTPS certificate on a server the phone
  can reach to subscribe and resubscribe, and its subscriptions stop
  silently while the phone cannot reach the server.
- The costs of Bark:
  - Bark's operator and Apple see metadata (device key, timing, size);
  - Bark's history holds the generic text;
  - a tap shows detail only when the server is reachable.

  The offline cached detail in M3 requirement 1 moves to the Web Push
  milestone.

**Owner setup (free, about 5 minutes):**

1. Install Bark from the App Store and allow notifications, including
   time-sensitive ones.
2. In Big Money: Settings → Phone alerts → Bark, then press "Make a key".
   Copy the 32-character key it shows once.
3. In Bark: Settings → Encryption. Choose AES-256 and GCM, then paste the
   key. The IV can be left empty, because each push sends its own.
4. In Bark's home screen, copy the push URL (`https://api.day.app/<key>`)
   and paste it into Big Money.
5. In Big Money, press "Send a test". The phone shows "Big Money — test".

**M3 changes if adopted:**

- The channel is `bark` (Web Push moves to a later milestone).
- Acceptance: a fixture `connection.attention` alert arrives on the phone
  as a generic, time-sensitive notification, decrypted by Bark. A reset
  Bark key raises `channel.push_stopped`. Quiet hours hold a delivery.
- M3 no longer needs HTTPS.

**Progress (2026-12-12):** M3 is implemented with Bark on
`claude/alerts-m3-bark` (architecture ledger L027, ALERTS.md Phone
delivery), with the coordinator's adjustments: quiet hours 22:00 to 07:00
by default in the person's timezone (none allowed, nothing breaks
through); a resolved or dismissed alert's queued push suppressed; more
than 3 due at once collapsed into one push; at most 10 pushes a channel an
hour with the rest rolled into one; the wire format checked against Bark's
source; the tap URL by alert id only; the key shown once with copy buttons
(no QR library) and a new key requiring a new test push; and the owner's
check list in ALERTS.md. The lock screen shows details by default, with a
generic setting (the owner's answer). As built, the setup order is: paste
Bark's push URL first, then Big Money shows the key.

### M4. More sources and preferences UI

Planned in detail on 2026-12-12, after M1 and M2 landed. The original
outline (`transaction.large`, `balance.low`, `summary.daily`, a settings
screen) stands. What changed is the split into four PRs and the fixes for
four gaps the code has today. It does not depend on the M3 channel
decision: everything below lands in the inbox. Push, per-type channels,
quiet hours and the lock-screen switch arrive with M3, which reads these
same settings.

**Progress (2026-12-12):** M4.1 is implemented on
`claude/alerts-m4-1-large-transactions` (#98). It refines two points of
this plan, both approved and recorded in decisions 2 and 4:

- **Marks per connection.** Decision 2's watermark is kept per connection
  (`alert_subject_marks`), set at the first evaluation that sees the
  connection collected once. A per-profile watermark alone would alert on
  a connection added later, through its own initial import; the
  coordinator's re-link test needs the same.
- **Transfers the bank names.** Decision 4 also excludes a transaction the
  bank itself calls a transfer or card payment (`transferHint`), even
  unmatched. Paying a card that is not linked is still money between the
  person's own accounts.

Review of #98 (coordinator, 2026-12-12), as built:

- **First import.** The cutoff waits for transactions delivered, or 7
  days after linking, not only a refresh that worked.
- **At most 5 at once** per connection per evaluation; the rest are one
  batch alert.
- **Neutral variant;** pending or posted is sealed. The plain key is
  documented, and replaced by an HMAC in M4.2.
- **Known limits, documented with strict expected-failure tests:** a
  posted charge that replaces a pending one without naming it gives two
  alerts; a small hold that posts large does not alert.

Contract: ALERTS.md (Events, `transaction.large`); decision: architecture
ledger L025.

**Progress (2026-12-12):** M4.2 is implemented on
`claude/alerts-m4-2-settings`: the settings tables, routes and handlers,
the threshold and on/off read from them, `balance.low`, and keyed digests
for `transaction.large` and `balance.low` keys (L026). As built, it differs
from this plan in four ways (all approved by the coordinator, 2026-12-12):

- **`PATCH /alerts/settings`, not `PUT`.** A change names only what it
  changes.
- **`connection.attention` cannot be switched off.**
- **Watched accounts are bank and wallet accounts** (wallet: a Venmo
  balance), each threshold in its own currency and scale.
- **An account no longer watched resolves its alert** (with "No longer
  watched."), rather than having it deleted.

**What the code has today (checked 2026-12-12):**

- **No "first seen" time outside the sealed payload.**
  `financial_transactions` is `(profile_id, id, account_id, payload)`.
  `observedAt` is inside the sealed payload, and every read sorts by
  `id` (a random UUID). A "new transaction" source would have to decrypt
  every transaction on every evaluation.
- **One ID per real charge.** Pending then posted keeps one canonical ID
  (`replacesExternalId`, `ingestObservation`). Amounts are signed `Money`,
  outflows negative. `status` is `pending`, `posted` or `removed`.
- **Transfers can be matched days late.** Matches between the person's own
  accounts are proposed or linked at the end of each ingested batch. The
  other side may arrive up to 5 to 7 days later, and a match can be
  dissolved.
- **Balances are the current balance only**, one row per account and
  source, with its own as-of time. There is no available balance, and none
  for investment accounts. `latestBalances()` is private to the service.
- **Accounts:** a sealed `{name, type, currency}`, where `type` is `bank`,
  `credit_card`, `wallet`, `loan`, `investment` or `other`. There is no
  closed flag; an account the bank stopped returning shows as `missing`.
- **No timezone for a person or a profile.** Job schedules do take a cron
  and an IANA timezone.
- **Evaluation already runs after ingestion.** The refresh's `afterOutcome`
  queues `alerts.evaluate` once the batch is stored, so new sources only add
  reports to the evaluation that already runs.

**Decisions this plan makes (the coordinator can overrule):**

1. **Event alerts in the framework.** M1 has only conditions, which resolve
   when a complete report no longer lists them. Events add their own path:
   - `raiseEvents(drafts)` upserts by key and never resolves on absence.
   - An event alert resolves when its fact goes away (the charge was
     removed, or matched as a transfer). Otherwise the sweep resolves it
     7 days after it opened, so the open list does not fill with history.
   - Resolved events then follow the same 30-day retention.
   - Raising an event that is already open, or already resolved, changes
     nothing, so pending then posted is one alert. A posted amount that
     differs from the pending one updates the payload without making the
     alert unread again.
2. **`first_seen_at` on canonical transactions** (a W2 change: a migration
   and an architecture-ledger entry):
   - It is set when the transaction is created and never updated.
   - Existing rows get the migration time, so history never alerts.
   - The financial service gains `transactionsFirstSeenSince(time)`, which
     decrypts only those rows.
   - The column is plain, like the table's other metadata. It reveals when
     activity arrived, not what it was.
   - A per-profile watermark in `alert_evaluations` holds the last time
     judged.
   - **Cutoffs per connection (approved by the coordinator, 2026-12-12,
     on #98).** Each connection has its own cutoff
     (`alert_subject_marks`), started by the first evaluation that sees
     its initial import in: a refresh that worked, and transactions
     delivered or 7 days since linking (review of #98: a first refresh can
     work and find nothing while the bank prepares the import). Only transactions
     first seen after their connection's cutoff are judged. So a bank
     linked later, or a re-link (a new Item, old rows imported again),
     never alerts on its initial import, which one per-profile watermark
     would.
3. **History is never "new".** Loading older history, or linking a bank
   that brings 90 days, creates transactions that are first seen now.
   `transaction.large` only considers a transaction whose own `date` is
   within 3 days of when it was first seen.
4. **Transfers:** alert at once unless the transaction is already in a
   proposed or linked match. If it is matched later, the alert resolves.
   The inbox then shows it as resolved, but a push already sent (M3)
   stays sent. Waiting up to 7 days for a possible match would defeat the
   alert. **Also skipped (approved by the coordinator, 2026-12-12, on
   #98):** a transaction the bank itself labels a transfer or card payment
   (`transferHint`), even with no match. Paying a card that is not linked
   is still money between the person's own accounts.
5. **Pending alerts.** A pending charge alerts. If it is removed (a
   declined or reversed authorization), the alert resolves.
6. **Who owns a setting.** What gets raised belongs to the **profile**:
   types on or off, thresholds, the accounts a low-balance alert watches.
   Raising is per profile, and every member sees the same alert. How an
   alert reaches someone belongs to the **person**: timezone, summary time,
   and in M3 channels, quiet hours and lock-screen detail. With one member
   per profile today this is invisible; it matters once W6.2 shares
   profiles.
7. **Turning a type off** resolves its open alerts (they stay in Resolved
   for 30 days) and stops evaluating it. Turning it on starts from now: the
   watermark moves to the time it was turned on.

**Types:**

| Type                | Kind      | Severity | Subject (key)            | Rule                                                                                                                                                                                                                                                                | Default           |
| ------------------- | --------- | -------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| `transaction.large` | event     | info     | canonical transaction id | An outflow at or above the threshold, in an account of type `bank`, `credit_card` or `wallet`, first seen after the watermark and dated within 3 days of that; not `removed`, not in a live transfer match. Threshold per currency; other currencies are not judged | On, 500.00 USD    |
| `balance.low`       | condition | warning  | account id               | The latest current balance of a watched `bank` account is below its threshold. The account must have a threshold set. Unknown while it has no balance; the alert is deleted with its account                                                                        | Off (no accounts) |
| `summary.daily`     | event     | info     | `summary:<date>`         | At the person's summary time: new transactions since the last summary (count, total outflow per currency), open alerts by type, connections needing them. Skipped when there is nothing new and nothing open                                                        | On, 08:00         |

Payloads, as for M1, carry identifiers and machine fields:

- **`transaction.large`:** account id and name, amount, merchant name,
  date, pending or posted.
- **`balance.low`:** account id and name, balance, threshold, as-of time.
- **`summary.daily`:** counts and totals.

Never account numbers or provider text.

**Settings storage (one migration):**

- `alert_profile_settings(profile_id, type, enabled, params)`: `params` is
  sealed (it holds amounts and account ids), and it exists only when the
  setting was changed.
- `alert_person_settings(user_id, timezone, summary_time)`: the app sends
  the browser's timezone the first time Alerts settings are opened, and
  whenever the person changes it.
- **Routes:** `GET` and `PUT /alerts/settings`, behind the same
  middleware as `/alerts`, with the loot-core handlers
  `alerts-settings-get` and `alerts-settings-set`.
- **Validation:** a threshold is a positive `Money` in a currency the
  profile has accounts in. An account id must belong to the profile. A
  timezone must be a valid IANA name.

**PRs:**

- **M4.1, events and `transaction.large`** (server and inbox wording):
  - the event path, `first_seen_at`, `transactionsFirstSeenSince` and the
    watermark, plus the source with its default 500 USD threshold (no
    settings yet);
  - the inbox row for the new type, in Source Health's grammar: account,
    merchant, amount in Mono, and "pending" when it is.
  - Acceptance (each with a test that fails first): Sandbox-shaped
    fixtures where a large outflow alerts once; pending then posted is
    still once; a later transfer match resolves it; a removed pending
    charge resolves it; history loaded later and a new link's backfill
    raise nothing; an inflow and a smaller outflow raise nothing.
- **M4.2, settings and `balance.low`** (server):
  - the two settings tables, the routes and handlers, the
    `transaction.large` threshold read from settings, and `balance.low`.
  - From the review of #98: `transaction.large` keys become an HMAC of the
    canonical id, keyed per profile from the vault, with open alerts found
    by their sealed payloads (L025 records the leak until then).
  - Acceptance: a watched account below its threshold alerts and resolves
    above it; an account with no balance stays as it is; turning a type off
    resolves its alerts; another profile's settings cannot be read or set.
- **M4.3, Alerts settings screen** (UI, Night Shift, `theme.*`):
  - Settings gets an "Alerts" section on desktop and phone, with a row per
    type: on or off, the large-transaction threshold, and the low-balance
    accounts with their thresholds (bank and wallet accounts listed by name
    from the financial account list).
  - `connection.attention` has no switch; the screen says it is always on,
    because it is how a person learns collecting stopped.
  - It also has the summary time, and the timezone it is read in.
  - Acceptance: before and after screenshots, Normal and Late, 1280 and 375. Saving a threshold changes what alerts, and a failed save leaves
    the old value with the reason shown.
- **M4.4, `summary.daily`:**
  - a per-person `alerts.summary` schedule (owner `user`, cron at
    `summary_time` in the person's timezone, recreated when either
    changes);
  - the summary's inbox row.
  - Acceptance: the summary arrives at the set local time across a DST
    change (a fake clock); a day with nothing new raises none; one summary
    per day, even when the job runs twice.

**Not in M4:**

- Per-type channels, quiet hours and the lock-screen detail switch (M3,
  once the channel is chosen).
- "Unusual spending" and "income arrived".
- Low-balance alerts on credit cards ("balance above").
- Available balance: Plaid's `available` is not stored, so `balance.low`
  uses the current balance, which can lag pending debits. Storing
  `available` is a W2 change worth its own small PR if the owner wants it.

**Questions:** none block M4.1. The coordinator may want to confirm
decisions 2 (a plain `first_seen_at` column on a W2 table) and 6 (per
profile versus per person) before M4.2.

### M5. Generic webhook channel (optional, on the owner's answer)

- Change: `webhook` adapter (POST JSON; Apprise and ntfy formats), per
  endpoint detail switch with an explicit warning.

W10.4 (budget-side sources) gets its own plan after M4.

## Approval (coordinator, 2026-12-12)

Approved: the W10 shape and M1–M5. Q3–Q6 take the recommendations as
defaults the owner can change. Q1, Q2 and Q7 go to the owner; M3 waits for
their answers. M1 notes: `connection.attention` reuses `connectionHealth()`'s
state names and the app's wording; raise once per profile with read and
dismissed per person; the roadmap entry and an architecture decision ship
with M1.

## Open questions for the owner

1. **Phone channel.** Web Push to the Home Screen app, or would you rather
   use an app you already have (ntfy, Pushover)?
   _Recommended:_ Web Push first; the webhook (M5) for anything else.
   _Owner (2026-12-12):_ iPhone; wants to explore Bark. _Revised
   recommendation:_ Bark on `api.day.app` with encryption on (see "M3 Bark
   spike"); Web Push later.
2. **Lock-screen detail.** Generic by default, amounts only if you switch
   them on?
   _Recommended:_ yes, generic by default.
3. **Email.** Do you want the daily summary by email too?
   _Recommended:_ no for now; push and inbox only.
4. **Quiet hours.** Should "needs you" alerts (a bank login expired) break
   through quiet hours?
   _Recommended:_ no; hold everything until quiet hours end, default
   22:00–07:00.
5. **Large transaction threshold.** Default $500, outflows only, transfers
   between your own accounts excluded?
   _Recommended:_ yes.
6. **Daily summary time.** 8:00 local?
   _Recommended:_ 8:00, on by default, skipped on days with nothing new.
7. **HTTPS.** Is the phone going to reach the server over a trusted
   certificate (for example Tailscale HTTPS or a reverse proxy with Let's
   Encrypt)? Web Push cannot work without it.
   _Recommended:_ confirm with the self-hosted-server session; M1 and M2 do
   not need it.
