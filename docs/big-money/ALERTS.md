# Alerts

W10's alerts tell the owner that something needs them without the app being
open. The server evaluates alert sources in the background, keeps every
alert in an inbox, and (from W10.2) delivers the ones the person chose to
their phone. The plan, with the delivery comparison and the milestones, is
[plans/alerts.md](../../plans/alerts.md); the decision is
[architecture ledger L023](ARCHITECTURE_LEDGER.md).

**Status (2026-12-12):** milestones 1 and 2 are implemented: the model,
storage, evaluation jobs, the `connection.attention` source, the inbox
routes and loot-core handlers (M1), and the inbox screen with an unread
count in the navigation (M2). M4.1 adds event alerts and
`transaction.large`. M4.2 adds settings (types on or off, thresholds,
watched accounts, a person's timezone and summary time), `balance.low`,
and keyed digests for the dedupe keys that would name a transaction or an
account. `budget.limit` (W10.4, 2026-12-17) tells of budgets, with its own
settings group, `bill.attention` (W10.4, 2026-12-27) of bills, and
`held.attention` (W10.4, 2026-12-31) of what bank sync holds back. There is no phone delivery (M3), no settings screen (M4.3) and no
`summary.daily` (M4.4) yet.

## Where it lives

`packages/sync-server/src/alerts/`:

| File                                                                            | Owns                                                                                                                        |
| ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `models.ts`                                                                     | Alert types, severities, drafts, source and event reports, the inbox view                                                   |
| `schema.ts`, migrations `…-alerts`, `…-alert-subject-marks`, `…-alert-settings` | `alerts`, `alert_user_state`, `alert_evaluations`, `alert_subject_marks`, `alert_profile_settings`, `alert_person_settings` |
| `payloads.ts`                                                                   | Reading a stored payload back into its type; refuses what does not match                                                    |
| `repository.ts`                                                                 | Profile-scoped SQL, payloads sealed; the sweep's cross-profile purge                                                        |
| `service.ts`                                                                    | Raise, resolve, remove, list, mark read, dismiss; events (`applyEvents`)                                                    |
| `sources/connection-attention.ts`                                               | Pure: connection health to alerts                                                                                           |
| `sources/transaction-large.ts`                                                  | Pure: new large outflows to event alerts                                                                                    |
| `sources/balance-low.ts`                                                        | Pure: watched balances below their thresholds to condition alerts                                                           |
| `sources/budget-limit.ts`                                                       | Pure: the budgets the app says are close or over to alerts, and months that ended                                           |
| `budget-reports.ts`                                                             | Checks the app's budget report and applies it                                                                               |
| `sources/bill-attention.ts`                                                     | Pure: the bills the app says need the person to alerts                                                                      |
| `bill-reports.ts`                                                               | Checks the app's bill report and applies it                                                                                 |
| `sources/held-attention.ts`                                                     | Pure: what the app says bank sync holds back to one alert                                                                   |
| `held-reports.ts`                                                               | Checks the app's held-back report and applies it                                                                            |
| `app-reports.ts`                                                                | What the reports share: the day, the currency, plain checks                                                                 |
| `sources/backup-attention.ts`                                                   | Pure: the backup job's status to the server owner's alert (W8.2)                                                            |
| `sources/backup-key-changed.ts`                                                 | Pure: the owner's last key replacement to a `backup.key-changed` event                                                      |
| `vault-key.ts`                                                                  | The key alerts are sealed with: `PLAID_ENCRYPTION_KEY`, Plaid on or not                                                     |
| `readers.ts`                                                                    | Gathers each source's facts; `readProfileReports` runs the types that are on                                                |
| `settings-repository.ts`                                                        | Settings SQL, parameters sealed                                                                                             |
| `settings-service.ts`                                                           | Settings validation, defaults, and turning a type on or off                                                                 |
| `jobs.ts`                                                                       | `alerts.evaluate`, `alerts.sweep`, `enqueueEvaluation`, `scheduleSweep`                                                     |
| `router.ts`                                                                     | `/alerts` routes                                                                                                            |
| `index.ts`                                                                      | `createAlertStore`, `createAlertSettings` and the public exports                                                            |

loot-core calls the routes from `server/financial/alerts.ts`
(`alerts-get`, `alerts-mark-read`, `alerts-dismiss`, `alerts-settings-get`,
`alerts-settings-set`); `server/financial/budget-alerts.ts` adds
`alerts-budget-report`, `bill-alerts.ts` `alerts-bills-report` and
`held-alerts.ts` `alerts-held-report`, all sent through `alert-reports.ts`. The types are `AlertEntity`, `AlertInbox`,
`AlertSettings` and `AlertSettingsChange` in `types/models/alert.ts`.

Alerts are on exactly when the server has its vault key
(`PLAID_ENCRYPTION_KEY`), with or without Plaid (W8.2 M2.1): the payloads
are sealed with it, like the financial records they describe. Their jobs run
when there is something to watch: Plaid connections or backups. Without the
key no alert job is registered, `GET /alerts` answers an empty inbox with
`enabled: false`, and backups still run and `/health` still reports them.

## The model

- An alert belongs to a **financial profile** and is raised once for it.
  Every member of the profile sees it (today a profile has one member).
  Read and dismissed are each person's own (`alert_user_state`).
- **Dedupe:** one row per profile, type and dedupe key. The key is made of
  identifiers only (`plaid:<item id>`). Raising is an upsert inside one
  write transaction, so a repeated or overlapping evaluation raises nothing
  new.
- **Conditions, not events (so far).** A condition alert is open while its
  source reports it and resolves when the source no longer does. Raising it
  again after that reopens the same row as a new occurrence (`openedAt`
  moves, and it is unread and undismissed again for everyone).
- **Variant.** A draft names what it says in a few machine words (for a
  connection, its verdict: `severity:reason`, such as `action:reauthorize`;
  never the raw health state, which changes each time a refresh starts and
  ends). When an open alert's variant changes, it
  counts as changed: `changedAt` moves, and it is unread and shown again to
  anyone who had read or dismissed it. A changed `lastSeenAt` alone does
  neither.
- **Severity:** `action` (something stopped until the person acts),
  `warning` (it will stop unless they act), `info`.
- **Payload:** typed per alert type, sealed with the vault and bound to its
  profile and alert id. Identifiers and machine fields only; never tokens,
  provider messages or account numbers. Type, key, severity, variant and
  times are plain, so lists and dedupe need no decryption.
- **Inbox:** open alerts, newest change first, then alerts resolved in the
  last 30 days. `unread` counts open alerts the person has neither read nor
  dismissed since they last changed. A row that cannot be read back (a
  payload that does not open or parse, a type this server does not know) is
  left out and logged by id and type only, never its payload; the rest of
  the inbox still shows.
- **A member added later** sees the profile's open alerts, and those resolved
  in the last 30 days, as unread: they have no read state yet. That is fine
  while sharing a profile (W6.2) is deferred.
- **Older evaluations lose.** Each report is applied with the time its
  source read it. `alert_evaluations` keeps the latest time applied per
  profile and type, and a report older than that changes nothing, so a slow
  run cannot resolve an alert a newer run raised, or reopen one it resolved.
  A stored time later than the current clock (the clock jumped back) is
  ignored, so it cannot freeze evaluation until the clock catches up.
- **Retention.** The hourly sweep deletes alerts resolved more than 30 days
  ago, with every member's read and dismissed state for them.

## Sources

A source returns a **complete report** for one alert type and profile:

- `subjects`: every key it watches (each connection), whatever its state;
- `raised`: what should be open now;
- `unknown`: keys it cannot judge yet, whose open alerts stay as they are.

Every other open alert of that type resolves. An alert whose subject is gone
(a removed connection), open or resolved, is deleted with its members'
state: there is nothing left to fix or to look at. Switching Plaid between
Sandbox and Production does the same to the other environment's alerts,
since its connections are no longer listed.

### Events

An **event** type (`EVENT_TYPES`; so far `transaction.large`) reports an
`EventReport` instead, applied by `applyEvents` with the same stale-run
guard:

- `current`: events that hold now. A new key opens, and is unread. A key
  that already exists is never raised again. An open alert takes the new
  payload (a pending charge that posted) without counting as changed, so
  read stays read; a resolved alert stays resolved.
- `ended`: its fact went away, and an open alert resolves.
- `gone`: nothing is left to show, and the alert is deleted.
- `marked` and `unmarked`: subjects (connections) the source saw ready for
  the first time, and those that went away. A mark is the time of the
  evaluation that set it (`alert_subject_marks`); only what arrives after
  it can raise.
- The hourly sweep resolves events open for more than 7 days
  (`EVENT_OPEN_MS`), so Needs you does not fill with history. Retention
  after that is the same 30 days.

### `transaction.large`

An outflow at or above the threshold arrived. The threshold is a fixed
500.00 USD until settings (M4.2); amounts in other currencies are not
judged.

A transaction raises when all of these hold:

- it arrived (`first_seen_at`, see FINANCIAL_DATA's "When a transaction
  first arrived") after its connection's cutoff. **Cutoffs are per
  connection**, not per profile: each starts at the first evaluation that
  sees the connection's initial import in, which is a refresh that worked
  (`lastSuccessAt`) and either transactions delivered from it or 7 days
  since it was linked (`READY_WITHOUT_TRANSACTIONS_MS`). A first refresh
  that worked but found nothing, while the bank prepares the import,
  starts nothing. A new link's initial import, and a re-link's (a new
  Item, the old rows imported again), never alert;
- its own date is within 3 days of its arrival, so history loaded later
  never alerts;
- it is in a `bank`, `credit_card` or `wallet` account, it is not
  `removed`, and it is not a transfer between the person's own accounts
  (in a proposed or linked transfer match). **A transaction the bank
  itself labels a transfer or card payment (`transferHint`) is skipped
  too, even with no match**: paying a card that is not linked is still
  money between the person's own accounts.

The key is `txn:<canonical id>`, so pending then posted is one alert. It
**ends** when the charge is removed (a reversed authorization) or turns out
to be a transfer (the other side arrived and matched), and is **gone** when
the transaction no longer exists. A charge already alerted on is not
re-judged against new arrival rules: it stays open, with its newest
payload, until one of these, or the 7 days.

The payload is the account id and name, the canonical transaction id, the
exact amount (`Money`, negative), the merchant when the source names one
(else the description, at most 100 characters), the date, and whether it is
pending. The inbox shows the merchant, the amount in its own currency in
Mono, the account and "still pending", with Dismiss and no "Open Bank
Sync".

Each evaluation reads what arrived since its previous one, less 10 minutes
of overlap (a batch's rows become visible when it commits), and opens only
those payloads and its open alerts'.

**At most 5 at once per connection.** In one evaluation, a connection's
five largest new large transactions are raised one by one, and the rest
become **one batch alert** (`kind: 'batch'`, key
`batch:<connection>:<evaluatedAt>`, the covered transaction ids sealed in
its payload). A covered transaction is never raised on its own later. A
batch stays open until the 7-day sweep. The inbox words it as "N more large
transactions", from that bank. This keeps a re-delivery from flooding a
phone once M3 exists.

**What the plain columns show.** Pending or posted lives only in the
sealed payload; the variant is a neutral `event`. Since M4.2 the
`dedupe_key` is a keyed digest (HMAC-SHA-256, keyed per profile from the
vault) of the source's own key (`txn:<id>`, or a batch's), so the
database no longer shows which transactions were large. Open alerts are
found by their sealed payloads (`eventsSince`), never by their keys. An
alert raised before M4.2 under a plain key keeps that key until it
resolves; nothing raises it twice, because the source knows its
transaction from the payload (architecture ledger L026). The type and the
times stay plain: someone with the database learns how many large
transactions there were and when.

**Threshold and on/off.** The threshold is the profile's setting (default
500.00 USD; other currencies are not judged). Turned off, the type is not
evaluated and its open alerts resolve. Turned back on, only what arrives
after that time can raise.

**Turning off cannot race an evaluation.** Turning a type off resolves its
alerts and counts as an evaluation of it at that moment, in one
transaction. A report read before then is older, so it changes nothing,
even once the type is back on. `apply` also reads, inside its transaction,
whether the type is on, and drops a report for a type that is off.

### `balance.low`

A condition (W10 M4.2): a watched account's latest current balance is
below the threshold the profile set for it. Severity `warning`.

- **Watched accounts** come from settings: the profile's own `bank` and
  `wallet` (a Venmo balance) accounts, each with a threshold in its
  currency. Off by default, with none watched.
- **Judged** on every evaluation from the financial store's balances, the
  latest a source reported per account. Strictly below the threshold
  opens an alert; equal does not.
- **It resolves only once the balance clears a margin:** the threshold
  plus the larger of 5% of it and 25 units of its currency (200.00 USD
  resolves at 225.00; 100,000.00 at 105,000.00). Until then the one alert
  stays open and is not raised again, so a balance moving around the
  threshold does not alert each time it dips. That matters most once
  alerts reach a phone. The payload carries this as `recoversAt`.
- **Unknown** (left as it is) while the account has no balance, or one in
  another currency. An account that is gone has its alert deleted (as for
  any condition subject that is gone).
- **Why it resolved** is sealed in the payload's `ended`: `recovered`
  (with the balance that cleared it), `unwatched` (the account is no
  longer watched; the inbox keeps it), or `turned-off` (low balances were
  turned off). Watched again and still low, the same alert opens again
  without it. A condition report can carry such endings (`ended`: drafts
  whose payload the alert resolves with).
- **The key** is a keyed digest of `account:<id>`, as above.
- **The payload:** account id and name, the balance, the threshold,
  `recoversAt`, when the bank reported the balance, and, once resolved,
  `ended`. The inbox shows the account and the balance in Mono, with
  Dismiss, and words it by state: "Below the $X you set.", "Not yet back
  above $Y." (over the threshold, short of the margin), and once resolved
  "Back to $Z.", "No longer watched." or "Low-balance alerts were turned
  off."
- **Limit:** it uses the current balance, which can lag pending debits;
  Plaid's available balance is not stored (plans/alerts.md, Not in M4).

**Known limits** (each has a strict expected-failure test in
`readers.test.ts`, which turns red when it is fixed):

- A bank that drops a pending charge and posts it as a new transaction
  without naming the pending one (no `pending_transaction_id`) gives two
  alerts: the pending one resolves (removed) and the posted one opens.
- A small hold that posts large (a $1 card check posted at $800) keeps its
  first arrival, so it is not new again and does not alert. Inside the
  10-minute overlap it can, by chance.
- An empty merchant shows as "Large transaction".

### `budget.limit`

Spending is close to a budget, or over it, for a category or the month as a
whole (W10.4, [plan](../../plans/budget-alerts.md), L058).

**The app works it out, because only it can read the budget.** Bank spending
also reaches the budget only through an open app. So **with Big Money closed on
every device nothing is told** until it is next opened. One left open, with
automatic bank sync on, tells with nobody there. Spending without a category
counts for none, as on the Budget page.

- **Which are told** (`loot-core/src/shared/budget-alerts.ts`, pure). The
  figures are the Budget page's own (`buildOverTime`); the limit is spent plus
  left, so it includes what earlier months left.
  - **Close:** 80% of the limit by default, and only while the share spent is
    ahead of the share of the month gone.
  - **Over:** more than the limit by default.
  - **Small budgets:** under 25 (dollars, or the currency's unit) never close;
    over only once over by 5.
  - **A planned bill is not close** (`isPlannedBill`): every payment this month
    comes from a schedule, or it is the only one and either uses the budget
    exactly or follows three months with at most one payment each. Over is
    still told.
  - **Never told:** no budget, a refund, a debt from earlier months that is more
    than the budget, a hidden category, and one set to "Never tell".
  - **The month as a whole:** scheduled payments still to come count toward over,
    as in the page's own sentence. They do not
    yet for a category, where the page shows them only as "after bills".
- **When the app looks:** 5 seconds after the budget changes or a sync ends, and
  every hour (`useAlertReports`). The same report is not sent twice within an
  hour.
- **`POST /alerts/budget`** `{today, currency, crossings}` carries only the
  budgets that crossed: id, name, level, spent, limit and due. The server's
  day must be within a day of `today`. A report of a month before one already
  reported changes nothing.
- **One alert per category and month.** Its key is a digest of the budget, month
  and category; the variant is `close` or `over`. `told` in the payload keeps
  the highest level told, so one that ends and comes back opens again without
  being news: nothing is pushed, and read stays read. Severity: `info` for
  close, `warning` for over.
- **The first report of a budget is not news.** What it has crossed already shows
  in the inbox, read by whoever's app sent it, and is not pushed. Turning the
  type off and on again does the same.
- **It ends** when a report no longer has it (a refund, more money, another
  level), when its month is over (the next report, or the hourly evaluation with
  no app open), or when the type is turned off.

### `bill.attention`

A bill needs the person (W10.4, L073). **A bill that will simply get paid is
never told.** Like budgets, schedules live in the budget, so the app works this
out (`loot-core/src/shared/bill-alerts.ts`, pure) and nothing is told while no
device has it open.

- **Which bills:** scheduled payments, and transfers to a card. Not income, nor
  other transfers.
- **`low`:** due within 3 days, and the account it is paid from would go below
  zero. Everything scheduled on that account until then counts in date order,
  money in first on a day, with what was due in the last 3 days and has not left
  yet. Only accounts that hold cash; a card is never short. A bill with no
  amount cannot be judged.
- **`overdue`:** more than 3 days late with no payment linked. One alert for a
  schedule, for its oldest unpaid date, however many went by.
- **Only from current data.** An account from a bank goes as far as the last
  sync into this budget (`BankBalanceCheck.asOf`), not as far as the server has
  collected since: a payment that was not imported yet is not a missed one.
  `low` needs a balance from the last 3 days; `overdue` needs the bank heard
  from more than 3 days after the due date. A schedule without an account goes
  by the bank heard from last. Bills that cannot be judged are sent as
  `unchecked`, and what was told of them stands.
- **`POST /alerts/bills`** `{today, currency, bills, unchecked}` carries only the
  bills that need the person: schedule, date, name, reason, amount, account name
  and what is short. A report of a day before one already reported changes
  nothing.
- **One alert per schedule and date**, its key a digest of the budget, schedule
  and date. It is told once as `low` and once as `overdue`, whatever comes and
  goes in between (`told` in the payload). Severity: `warning`.
- **The first report of a budget is not news**, as for `budget.limit`, and
  neither is the first after the type is turned back on.
- **It ends** (`settled`) when a report no longer has it: paid, moved, or the
  account covers it; or when the type is turned off.

### `held.attention`

Bank sync holds changes back that only the person can let in (W10.4, L074): the
rows of Review's "Held back by bank sync" list. What is held depends on the
budget's own rows, so the app works it out from that same list
(`financial-held-review`), and nothing is told while no device has it open.

- **Which holds** (`waitsForPerson` in `loot-core/src/shared/held.ts`):
  reconciled, split, in the budget twice, a copy that is not the row bank sync
  wrote, and a closed account. Not those that clear by themselves: another
  device's rows still to arrive, and a holding still without a price. Review
  lists those too, so its count can be higher.
- **`POST /alerts/held`** `{today, held}`: for each topic its account's name and
  how many changes it stands for. A topic is the held change; a closed account
  is one topic, however many transactions its bank still sends. No payee, amount
  or date is sent. A list that cannot be read is not sent, so what was told
  stands. A report of a day before one already reported changes nothing.
- **One alert per budget,** with the count and the accounts. It is new again only
  when a topic is held that was never told (`told`, and `news` in the variant):
  fewer of them, or one that comes back, is not news. Severity: `warning`.
- **The first report of a budget is not news**, as for `budget.limit`, and
  neither is the first after the type is turned back on.
- **It ends** (`settled`) when nothing waits for the person, or when the type is
  turned off. "Keep it as it is" is an answer too: dismissed, it stays hidden
  until something new is held.

### `connection.attention`

Reads the same connection list and health Connections shows
(`plaidConnections()`, which calls `connectionHealth()`), so the alert is
open exactly while the connection row asks for something:

| Health                                              | Alert                             |
| --------------------------------------------------- | --------------------------------- |
| `action_needed` with something to do                | open, `action`                    |
| `action_needed` with action `wait`                  | open, `warning`                   |
| `reauthorize_soon` on a connection still collecting | open, `warning`                   |
| `stale`                                             | open, `warning`                   |
| `healthy`                                           | resolves                          |
| `pending`, `refreshing`, `retrying`                 | unknown: an open alert stays open |

The payload carries `provider`, `connectionId`, `institutionName`, and the
health's `state`, `action` and `code`, never its message. The inbox (M2) words
the alert with the same functions as the connection row
(`connectionStatus`, `connectionHint`), so the inbox and Connections cannot
disagree. A `retrying` connection is not alerted on: the job is still
trying, and the row itself says so.

### `backup.attention`

Scheduled backups ([BACKUP.md](BACKUP.md)) belong to the server, not to a
profile. **Routing (decided 2026-12-12):** the alert is raised only on the
**server owner's personal profile**: the personal profile of the user with
`owner = 1` (the person who signed up first). An owner with an account comes
first; the unnamed user from shared-password days (an empty or NULL user
name) counts only when no such owner has a personal profile, so a server
still signing in with the shared password alerts its owner, and a leftover
placeholder beside a real account does not take the alert. The server logs
once per start which profile receives backup alerts, and whether it is that
unnamed owner's. Should more than one owner ever
have one, the oldest personal profile (`created_at`, then row order) is
chosen, so every run picks the same one. With no such profile the alert is
not raised, and each backup attempt logs one warning without data. Other
members never see it. This is a source like any other, not a change to the
alert model.

It reads the `backups.run` job's status, the same one `/health` reports, and,
with an off-site bucket set, the `backups.offsite` job's. A failing backup
comes first:

| Backup job                                          | Alert                                                   |
| --------------------------------------------------- | ------------------------------------------------------- |
| latest run `failed` or `dead` (no retry left)       | open, `action`                                          |
| no success in 48 hours, or ever                     | open, `warning`                                         |
| a run queued or running (the first, or a retry)     | unknown: an open alert stays open                       |
| succeeded in the last 48 hours                      | resolves                                                |
| off-site copy (M3) `failed` or `dead`, backups fine | open, `action`, code `offsite`                          |
| off-site copy queued or running, backups fine       | unknown: an open alert stays open                       |
| off-site copy fine, but some backups skipped        | open, `action`, code `offsite-skipped`, `skipped` count |
| on, but no backup key saved yet (M2.1)              | open, `action`, reason `no-key`                         |
| turned off (`BACKUP=off` or Settings, M2.1)         | resolves, and is kept as resolved                       |

The owner's setup comes first: off resolves, no key raises `no-key`
("Backups are on, but no backup key is saved yet. Open Settings to save
one."). The alert model has no resolution reason, so a resolved row reads
"Backups no longer need attention" whether it was fixed or turned off. The
sweep always watches the owner's profile, so an alert from before backups
were turned off still resolves.

The payload is `reason` (`failed`, `stale` or `no-key`), `lastSuccessAt`,
`lastFailureAt`, for `offsite-skipped` a `skipped` count (a positive
integer), and, for `failed`, a `code` from a closed set
(`backups/problems.ts`), each with one fixed phrase. Never a path, a host
name or a library's text, since a notification may reach a lock screen:

| `code`            | From the job's error                                | Phrase                                                               |
| ----------------- | --------------------------------------------------- | -------------------------------------------------------------------- |
| `key`             | `backup.no-recipients`, `invalid-recipient`         | The backup key is missing or not valid.                              |
| `folder`          | `backup.no-directory`                               | No backup folder is set.                                             |
| `space`           | `backup.ENOSPC`, `EDQUOT`                           | The backup folder is full.                                           |
| `access`          | `EACCES`, `EPERM`, `EROFS`, `ENOTDIR`, `ENOENT`     | The server can't write to the backup folder.                         |
| `offsite`         | `backup.offsite-*` (the `backups.offsite` job)      | The off-site copy could not be uploaded; the local backups are fine. |
| `offsite-skipped` | a successful off-site run that skipped some backups | Some backups could not be uploaded off-site; the others are there.   |
| `other`           | anything else                                       | The backup could not be made.                                        |

A notification's generic title, when delivery exists (W10.2), is "Backups
need attention"; the phrase is the detail. Key `backup:server`. Evaluation
runs after every backup attempt (the job's `afterOutcome`) and in the hourly
sweep, which watches the owner's profile while backups are configured.

Alerts need the vault key, not Plaid: a server with backups and the key
but no Plaid gets backup alerts. Without the key there is no backup alert.
The job then logs every failed run (`Backup failed (backup.ENOSPC): The
backup folder is full. It will be tried again.`) and `/health` reports it.

### `backup.key-changed`

The server owner replaced the backup key in Settings (W8.2 M2.1). An event,
`info`, raised once per change on the server owner's personal profile, as
`backup.attention` is. Payload `{ changedAt }` (an ISO time); key
`backup:key-changed:<changedAt>`, so a later change raises another. The
inbox reads "Backup key changed", `key changed`, and "Keep your old key:
backups made before <date> need it." Like every event, it stays open seven
days, then moves to Resolved. The source reports it only while the change is
within those seven days, so once the sweep resolves it and later purges it,
it never opens again. The server keeps only the time of the last change
(`backup_settings.key_changed_at`), never a key.

## When evaluation runs

`alerts.evaluate` runs every source for one profile (owner `profile`, one
live job per profile, `rerunIfRunning`). It is queued:

- after every attempt of a connection's refresh, succeeded or failed, from
  the job's `afterOutcome` hook ([JOBS.md](JOBS.md)), which fires once the
  attempt's result is recorded. The evaluation reads health that already
  includes it, with no delay to get wrong. If an evaluation is already
  running, joining it asks for one more run after it. The hook runs at most
  once and can be skipped (a crash, a shutdown, a lost lease), so an alert
  can be up to about an hour late, until the sweep;
- when a Plaid webhook is new (it can change health without a refresh);
- when a connection is removed, so its alerts go;
- by `alerts.sweep`, an hourly `system` schedule. It purges alerts resolved
  past the inbox window, then queues an evaluation for every profile with a
  stored Plaid connection or with open alerts (a profile whose last
  connection went). It reads no payloads; each evaluation runs under its
  profile's owner check. This is what notices a connection going `stale`,
  which has no event.

The jobs follow [JOBS.md](JOBS.md): retries, leases and owner checks come
from the framework, and no alert code runs a timer.

## Routes

`/alerts`, behind `validateSessionMiddleware` and
`requireProfileMiddleware`; no budget needed. `Cache-Control: no-store`.

| Route           | Body                      | Answers                                     |
| --------------- | ------------------------- | ------------------------------------------- |
| `GET /`         |                           | `{enabled, alerts, unread}` for this person |
| `POST /read`    | `{ids: string[]}` (1–200) | `{updated}`: how many were this profile's   |
| `POST /dismiss` | `{ids: string[]}` (1–200) | `{updated}`                                 |
| `POST /budget`  | the app's budget report   | `{raised}`: how many are news               |
| `POST /bills`   | the app's bill report     | `{raised}`: how many are news               |

An id of another profile is skipped, not an error, and nothing is written
for it. With alerts off, `POST` answers 503 `alerts-disabled`.

### Settings

| Route             | Body                | Answers                                |
| ----------------- | ------------------- | -------------------------------------- |
| `GET /settings`   |                     | `{profile, person}`                    |
| `PATCH /settings` | a change (any part) | the settings after it, or 400 `reason` |

`PATCH`, not `PUT`: a change names only what it changes, and the rest
stays. It is applied whole or not at all.

- **`profile`** (decision 6, what is raised): `transaction.large`
  `{enabled, threshold}` and `balance.low` `{enabled, accounts:
  [{accountId, threshold}]}`; and `budget.limit` `{close, over, month,
  categories: [{categoryId, close}]}`, where a level is a percentage or `null`
  for never, `close: null` on a category means it is told nothing, and the type
  is on while close or over is; and `bill.attention` `{enabled}`, on by default.
  `connection.attention` cannot be turned off:
  it is how the person learns collecting stopped.
- **`person`** (how alerts reach this person): `timezone` (IANA, null until
  the app sends one) and `summaryTime` (`HH:MM`, default `08:00`), for the
  daily summary (M4.4); `quietHours` (`{start, end}` as `HH:MM` in
  `timezone`, default 22:00 to 07:00, `null` for none) and `lockScreen`
  (`detailed`, the default, or `generic`), for phone delivery (M3).
- **Refusals** (400, nothing saved): `invalid-alert-settings`,
  `invalid-alert-type`, `invalid-alert-threshold` (not a positive whole
  number of minor units, or not in a currency and scale of one of the
  profile's accounts), `invalid-alert-account` (not this profile's bank or wallet
  account, or listed twice; at most 50), `invalid-alert-budget`, `invalid-alert-timezone`,
  `invalid-alert-summary-time`, `invalid-alert-quiet-hours` (not `HH:MM`,
  or a start equal to its end), `invalid-alert-lock-screen`.
- **Storage:** `alert_profile_settings` (one row per type once changed,
  `params` sealed with the profile and type bound in, `enabled_at` when it
  was last turned on) and `alert_person_settings` (per user). Both
  routes work whenever the server has its vault key, with or without Plaid
  (without it there are no accounts to name); otherwise they answer 503
  `alerts-disabled`.
- **A change queues an evaluation** of the profile, so a new threshold
  applies at once. If queueing fails, the change still stands and the
  hourly sweep evaluates it.
- **Unreadable stored settings** (sealed under another key, or damaged)
  read as the defaults, with one warning per profile and type for each
  process (`alert-settings-unreadable`, with the type only). They never
  fail an evaluation, which would stop connection alerts too.

### Channels

A person's phones (M3). Each route acts only on the signed-in person's own
channels in the request's profile; anyone else's id answers 404
`channel-not-found` and changes nothing.

| Route                     | Body                       | Answers                                      |
| ------------------------- | -------------------------- | -------------------------------------------- |
| `GET /channels`           |                            | this person's channels, never their keys     |
| `POST /channels`          | `{target, label?, appUrl}` | `{channel, secret}`: the AES key, this once  |
| `POST /channels/:id/key`  |                            | a new `secret`; the channel is pending again |
| `POST /channels/:id/test` |                            | `{status, code}` of one test push, sent now  |
| `DELETE /channels/:id`    |                            | `{removed: true}`                            |

`target` is Bark's push URL (`https://api.day.app/<device key>/...`) or
the bare device key; anything else, `http`, or a URL with a user name
answers 400 `invalid-bark-target`. Another Bark server
(`https://host/<prefix>/<device key>`, the key last; the prefix is kept)
is for the **server owner only** (`users.owner = 1`; an admin who is not
the owner is refused too); anyone else gets 400 `bark-server-owner-only`.
Ownership is checked again at every send, test pushes included: if it has
passed to someone else, what is queued is `suppressed` with
`BARK_SERVER_OWNER_ONLY`. Otherwise any member could make the sync server
send requests to private or tailnet hosts and read back status codes. `appUrl` is the
origin the browser was on (`invalid-app-url` otherwise): a tap on a push
opens it again. With alerts off, every route answers 503
`alerts-disabled`.

## Phone delivery

M3 sends alerts to the person's iPhone through
[Bark](https://github.com/Finb/Bark), on its hosted server `api.day.app`,
with Bark's end-to-end encryption always on. The Bark server and Apple see
the device key, a random IV, an opaque id, the push's time and size; the
words and the link are inside the ciphertext. Code: `alerts/delivery/`.

### The wire format, as Bark reads it

Checked on 2026-12-12 against the Bark app's source at master
`4fbac547ba1a537557955ee950d250c48154c34d` (2026-12-09; the newest tag is
1.1.4, and there are no GitHub releases) and
[bark-server](https://github.com/Finb/bark-server), both MIT. Line numbers
are at that commit.

- **Algorithm** (`Model/Algorithm.swift`): modes CBC, ECB and GCM
  (lines 17-22); key length 16/24/32 characters (24-34); a GCM IV is 12
  characters (67-77); GCM is `GCM(iv: iv.bytes, mode: .combined)` (89-90)
  and the key `key.bytes` (107-108); decrypt base64-decodes, then AES
  (115-149). Big Money uses **AES-256-GCM**, 32-character key, 12-character
  IV, both from `A-Za-z0-9`, so a character is a byte.
- **Ciphertext:** with `.combined`, CryptoSwift expects the tag after the
  ciphertext. Bark passes no tag length, so it is CryptoSwift's default.
  We send Node's 16-byte tag. Bark's own source does not state the
  length, and CryptoSwift itself was not read.
- **IV in the push** (`NotificationServiceExtension/Processor/
  CiphertextProcessor.swift`): reads `ciphertext` (lines 15-18) and passes
  `userInfo["iv"]` to `decrypt` (22); `decrypt` loads the saved settings
  and replaces their IV with the push's when one is sent (77-84; the
  comment at 75 says the sent one wins).
- **Plaintext** (same file): keys lowercased (103-116); title, subtitle,
  body, group, sound and badge applied (26-50); then `userInfo` becomes
  the decrypted map (55-58), so nothing outside the ciphertext survives
  but what the server adds. `level` is read by `LevelProcessor.swift`
  (13, mapped at 25-31), `isarchive` and `url` by `ArchiveProcessor.swift`
  (12-24). The processors run in the order set in
  `NotificationService.swift` (19-34), ciphertext first.
- **Test vector:** Bark's `docs/en-us/encryption.md` gives one example,
  AES-128-CBC with key `1234567890123456` and IV `1111111111111111`. It
  decrypts in our test with the key and IV used as their characters, as
  the fake server reads them. There is no GCM example in Bark's docs. Big Money puts all six
  inside: `title`, `body`, `level`, `url`, `group: "Big Money"`,
  `isarchive: "1"`.
- **Request** (`route_push.go`): `POST /push`, JSON. Only `device_key`,
  `ciphertext`, `iv` and `id` are sent. Every key in the request reaches
  APNs in clear, so nothing else goes there. A clear `iv` overrides the IV
  stored in the app, so each push has its own. `id` is the APNs collapse
  id: the alert's id (a changed alert replaces its notification), or a
  random one for a summary.
- **Answers:** 200 sent; 400 "failed to get device token" or "device token
  invalid", and APNs' `BadDeviceToken`, `Unregistered`, 410: the phone is
  gone; 429, 5xx, 405, 408 or no answer: try again; anything else fails.
  A phone with the wrong key shows Bark's own "Decryption Failed".
- **Not checked:** Bark's other processors (Markdown, badge), its payload
  size check (APNs allows 4 KB; our pushes are far below), and which
  CryptoSwift version the app pins.

Severity maps to Bark's `level`: `action` to `timeSensitive`, `warning` to
`active`, `info` to `passive`. Nothing is `critical`.

### What a push says

`lockScreen: detailed` (the owner's default) shows the alert in its own
words: "$1,234.56 at Merchant", "Checking is low", "$312.50, below the
$500.00 you set". `generic` says only what kind of alert it is ("A balance
is low") and "Open Big Money to see it." A summary is "N new alerts". The
`url` is `<appUrl>/inbox?alert=<id>`: the alert's id and nothing else, no
amount or merchant. It opens the inbox at that alert, whenever the app is
reachable (over Tailscale later is fine: the inbox reads the alert then).

### Rules

- **Fan-out:** each alert an evaluation surfaces (new, reopened, or
  changed) is queued once for each working channel of each enabled member
  of the profile. One delivery per (channel, alert change): queuing twice
  sends once. At send time the phone's owner must still be an enabled
  member, or what is queued is `suppressed`.
- **One push per row, whatever runs:** a run decides and claims its rows
  (`queued` to `sending`, with a claim id) in one transaction; another run
  on the same channel sees only what is still queued. The hourly cap is
  checked in that transaction and counts pushes in flight. A claim older
  than 5 minutes (a run that died; the job times out at 60 s) goes back
  to the queue. A result is written only while the run's own claim still
  holds the row, so a run that outlived its claim changes nothing and sends
  no more.
- **Pending until tested:** a new channel, or one with a new key, gets
  nothing until a test push gets through. Its key is answered once; a new
  key invalidates the old one.
- **Quiet hours:** a delivery that falls in the person's quiet hours waits
  until they end, in the person's timezone (the browser's when none is
  stored). Nothing breaks through, urgent alerts included. Checked when the
  push is queued and again when it is sent, so one the cap postponed or a
  retry that lands in quiet hours waits too. The end is found on the
  person's wall clock (Intl), so a daylight-saving change during the night
  still ends it at, say, 07:00 local.
- **Nothing stale:** when a delivery's turn comes, an alert that resolved,
  was deleted, or was dismissed by that person is `suppressed`; one more
  than 24 hours late is `expired`.
- **Budgets together:** a `budget.limit` push waits for the next whole minute at
  least 30 seconds away, so one bank refresh is one message and a slip corrected
  at once is none. Two or more due together are one push, "3 budgets are close
  to their limit, or over it", with up to four named. One whose month has ended
  is `suppressed`.
- **Collapse:** more than 3 due at once on a channel go as one "N new
  alerts" push. A burst after a sync already arrives as one batch alert
  (M4.1).
- **Cap:** at most 10 alert pushes a channel in any hour (a summary counts
  once, a test push not at all). The rest wait until the oldest leaves the
  hour, then go together.
- **Bark down:** the `alerts.deliver` job retries with backoff (1 minute
  doubling to 30, 5 attempts), then marks them `failed` with our code.
- **Phone gone:** the channel turns `gone`, its queue too, and the
  `channel.push_stopped` alert opens in the inbox (a `warning`, with "Open
  Settings"). It is the phone owner's alone: other members neither see it
  in their inbox nor get its push (its payload names the owner). A test push that gets through, after a new key, resolves it;
  removing the channel deletes it.

### Storage

- `alert_channels` (migration `1797700000000-alert-delivery`): profile,
  person, label, state (`pending`, `active`, `gone`), times. The Bark
  server, device key, AES key and `appUrl` are sealed together with the
  vault, bound to profile, person and channel. Never logged, never in
  `/health`, never answered after creation.
- `alert_deliveries`: one row per push of an alert change to a channel:
  state (`queued`, `sent`, `failed`, `gone`, `suppressed`, `expired`),
  attempts, our error code, due and sent times. No text and no keys. The
  last five test pushes are kept. The hourly sweep deletes deliveries of
  alerts that are gone after two days (they count toward the cap until
  then) and every delivery after 30 days.
- `alert_person_settings` gains `quiet_hours` and `lock_screen`.

### Setting up a phone (the owner's check list)

1. On the iPhone, install **Bark** from the App Store, open it, and allow
   notifications (Time Sensitive too, so action alerts can break through
   Focus).
2. In Bark's home screen, copy the push URL
   (`https://api.day.app/<your key>/…`).
3. In Big Money: **Settings → General → Phone notifications**. Paste the
   URL, give the phone a name, and press **Add phone**.
4. Big Money shows a **key** and an **IV**, once. In Bark, open its
   encryption settings, choose **AES256** and **GCM**, paste both, and
   save.
5. Back in Big Money, press **Send test push**. The phone shows "Big Money
   test"; the phone turns **on**. If it shows "Decryption Failed", the key
   or IV was mistyped: press **New key** and type the new one.
6. Choose **Quiet hours** (22:00 to 07:00 by default) and **Lock screen**
   (details, or generic text).

QR code: not offered. The repository has no QR library, and the key is
copied with a button instead.

## The inbox screen

`packages/desktop-client/src/components/alerts/`, route **`/inbox`** (the
server's routes are `/alerts`, so the page cannot share the path), titled
Alerts:

- **Navigation.** "Alerts" is in the desktop's "…" menu (or a tab, if the
  person makes it one) and on the phone's More page, with the unread count beside it in Mono, in the
  needs-you color, and nothing when nothing is unread
  (`UnreadCount.tsx`). The "…" and the phone's More tab add it to
  the count of Schedules, so it shows from anywhere. Screen readers hear it with the link (", 2
  unread alerts"); it is not a live region, since it sits inside links and
  would speak each poll once per copy on screen. The inbox is read with
  TanStack Query (`alertQueries.inbox`), every minute, when the app regains
  focus, and when Connections sees a connection's health change (at once and
  again 5 seconds later, since the server evaluates alerts in a job just
  after the refresh is recorded).
- **Rows** follow Source Health: the institution, the same hint and Mono
  status as its Connections row (`alertMessages.ts` calls `connectionStatus`
  and `connectionHint` with the alert's health fields), and since when.
  Open alerts offer "Open Connections" and "Dismiss"; dismissed ones only
  "Open Connections" (the server has no un-dismiss). "Open Connections" goes to
  `/connections?connection=<id>`, which scrolls to that connection and marks
  its row with the signal color.
- **Backup rows** (`backup.attention`, the server owner only) read "Server
  backups", with `! backup failed` (error tone) or `! backup overdue`
  (attention tone). The hint is the problem's fixed phrase, the same as the
  server log's, then when the last backup was, or "No backup has been made
  yet.", then "Check the server log or /health for details." They offer
  only "Dismiss": a backup is fixed in the server's
  settings, not in the app. Resolved: "Backups are working again."
- **Budget rows** (`budget.limit`) name the category, or "December as a whole":
  "$418.00 of $500.00 spent. 12 days left in the month.", with `$82.00 left` or
  `! $12.40 over`. "Open Budget" goes to `/budget?category=<id>&alert=<id>`,
  which shows this month, scrolls to the category, tints its row and marks the
  alert read. A push opens the same address.
- **Bill rows** (`bill.attention`) name the bill: "$1,200.00 is due Jan 3.
  Checking looks too low, counting what is scheduled before it." with
  `! $800.00 short`, or "$1,200.00 was due Jan 3, and no payment has shown up."
  with `! overdue`. "Open expected payments" goes to `/schedules`. A push opens
  the inbox at the alert.
- **Lists.** "Needs you" (open, not dismissed); "Show dismissed (n)"; and
  "Resolved in the last 30 days", without actions.
- **Read.** Opening the page marks the open unread alerts read for this
  person; the ones it showed unread keep a "new" mark while the page stays
  open. Marking read is its own request, apart from Dismiss, and counts
  only once the server accepts it: a failure is logged, not shown, and the
  next read of the inbox tries again.
- **Phone.** The page has a Back button to More, like other phone pages.
- **States.** Loading; a problem with the reason and "Try again", never an
  empty inbox; a budget the server does not serve; a server with alerts off;
  and "Nothing needs you right now."

## Tests

- `alerts/alerts.test.ts` (real SQLite): the source's mapping of every
  health state; a "sign in soon" alert not surfacing again as refreshes
  come and go; raising once on repeat and from a second database
  connection; resolve and reopen; a removed connection's alerts deleted
  with their member state; an older evaluation ignored; an unreadable row
  skipped and logged without its payload; staying open while refreshing or
  retrying; a changed variant surfacing again; the 30-day window; refused
  drafts; per-member read and dismissed; another profile's
  alerts neither listed nor marked; sealed payloads (no name or code in the
  table) bound to their profile; cascade with the profile; and the jobs end
  to end: a refresh failing for a login raises the alert, a successful one
  resolves it, an evaluation already running when the refresh ends is run
  again after it, the sweep queues one evaluation per profile, including a
  profile with only open alerts, and it purges expired alerts.
- `alerts/readers.test.ts` (real SQLite, the real financial store, a fake
  clock): `transaction.large` alerting once with its payload; nothing for an
  inflow, a smaller outflow, a bank-named transfer, a loan account or
  another currency; pending then posted as one alert that stays read; a
  removed pending charge and a later transfer match resolving it; nothing
  for history loaded later; nothing for a connection added later or a
  re-link's import, then alerts on both; the 7-day expiry; a resolved event
  never raised again; refused report kinds and payloads; and the evaluation
  job applying event reports.
- `financial/first-seen.test.ts`: `first_seen_at` set on insert and kept
  through pending then posted; reads since a time; another profile's rows
  neither listed nor read; the migration dating existing rows and going
  down and up.
- `alerts/router.test.ts`: the list for the signed-in person only, marks
  stored for that person, another profile's id not marked, bad ids, no
  session, and alerts off; settings read and changed through the routes
  and read back from storage, another profile's account refused with
  nothing saved, each profile's settings apart, 503 when off, and no
  session.
- `alerts/settings-service.test.ts` (real SQLite): the defaults; a change
  saved, the rest kept, amounts and account ids sealed; every refusal
  saving nothing, a valid part included; turning a type off resolving only
  its alerts and on starting from then; each profile and person apart; the
  tables' up, down and up.
- `alerts/readers.test.ts`, M4.2: keys that do not contain the transaction
  or account id; an alert raised under a plain key kept as one alert until
  it ends; `balance.low` alerting below, staying one alert, resolving at
  the threshold, left as it is without a balance, and nothing before a
  first balance; the threshold from settings; a type that is off not
  evaluated, and nothing from while it was off once on again.
- loot-core `server/financial/alerts.test.ts`: the handlers' URLs and
  bodies, errors as results, and no request without a session.
- desktop-client `components/alerts/AlertsPage.test.tsx` (real page and
  router; only `send` is a fake inbox): four connection states in Bank
  Sync's words, a failed and an overdue backup in their fixed phrases with
  Dismiss and no Connections, marking read once and keeping "new", dismissing into the
  dismissed list, only "Open Connections" on a dismissed alert, the "Needs
  you" heading, a failed mark kept unread, quiet and retried, Dismiss not
  held while marking, resolved alerts without actions, "Open Connections" to
  the alert's connection, the phone Back button, the problem and "Try
  again", the not-served and alerts-off notes, and the unread count read
  as words with its link; M3: the alert a push opened (`?alert=id`)
  marked, even a dismissed one, and a stopped phone sent to Settings.
- `alerts/delivery/service.test.ts` (real SQLite, a fake Bark server on
  localhost that decrypts as the app does, the real `fetch`; nothing calls
  `api.day.app`): only `device_key`, `iv`, `id` and `ciphertext` on the
  wire and nothing readable in them; the decrypted text, level and tap URL;
  a new IV per push; a wrong key showing "Decryption Failed"; generic text
  with no amount or name; every member's phone and no one else's; one push
  per alert change; nothing before a test push; quiet hours moving delivery
  to their end in the person's timezone, then what is still open collapsed
  (resolved and dismissed suppressed); three sent one by one; the hourly
  cap with the rest rolled into one; retries then `failed`; a day late
  `expired`; a gone phone stopped with its alert raised and resolved by a
  test push after a new key; a new key the old cannot read; another
  person's channel refused; non-https targets refused; keys absent from
  the table, the list and logs; the tables' up, down and up.
- After the review of #109: two runs at once sending each push once; a
  push in flight counted toward the cap; a stale claim sent, a fresh one
  left; a cap postponement and a retry landing in quiet hours held until
  they end; nothing to someone who left the profile or was disabled; a
  stopped phone told only to its owner, not even queued for others; a Bark
  server of one's own for the server owner only, with its path kept; and
  Bark's documented example decrypting. `quiet-hours.test.ts`: the end at
  07:00 local on an ordinary night and across both daylight-saving
  changes.
- `alerts/delivery/router.test.ts`: the key answered once and never
  listed; the test push to the phone's own server; another person's phone
  refused for test, key and delete with nothing changed; bad targets and
  app URLs; no session; alerts off.
- `alerts/alerts.test.ts`, M3: an evaluation hands what it surfaced to
  delivery, and survives delivery failing.
- desktop-client `settings/PhoneNotifications.test.tsx`: adding a phone,
  the key shown once with Bark's steps, the test push turning it on; a
  refused URL; quiet hours saved with the timezone, and none; the
  lock-screen choice; nothing shown without a server.
- `mobile/MobileNavTabs.test.tsx`: the count on the More tab, and nothing
  when nothing is unread.
- `banksync/BankConnections.test.tsx`: the alert's connection scrolled to
  and marked; the unread count updated when a refresh ends, without the
  inbox's poll.

- `budget.limit`: loot-core `shared/budget-alerts.test.ts` (levels, the month's
  pace, small budgets, planned bills, refunds, the month with bills to come) and
  `server/financial/budget-alerts.test.ts` (a real budget file, what is sent and
  when); `alerts/budget-reports.test.ts` (real SQLite: the quiet first report,
  each level once, a new month, another budget, off and on, nothing readable in
  the plain columns); `alerts/delivery/service.test.ts` (one push for several);
  desktop-client `settings/BudgetAlerts.test.tsx`, `AlertsPage.test.tsx` and
  `budget/overTime/BudgetOverTimePage.test.tsx` (the link).

- `bill.attention`: loot-core `shared/bill-alerts.test.ts` (the order money moves
  in, days ahead and late, old data) and `server/financial/bill-alerts.test.ts`
  (a real budget file: figures, a linked payment, a card's payment, a bank that
  is behind, what is sent and when); `alerts/bill-reports.test.ts` (real SQLite:
  the quiet first report, each reason once, unchecked bills, another budget, off
  and on, refused reports); `alerts/router.test.ts`;
  `alerts/delivery/service.test.ts` (the push); desktop-client
  `settings/BillAlerts.test.tsx` and `AlertsPage.test.tsx`.

## Not yet

- A second channel kind (Web Push or a webhook, M5), per-type channel
  choices, and a self-hosted Bark server.
- The settings screen (M4.3) and `summary.daily` (M4.4).
- Budget, bill and held-back alerts while no app is open, and scheduled payments counted for one
  category.
- Changed prices of a bill (W4.2 M3).
