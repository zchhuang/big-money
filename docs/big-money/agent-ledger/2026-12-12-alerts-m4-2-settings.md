# 2026-12-12 — W10 M4.2: alert settings, `balance.low`, keyed dedupe keys (`claude/alerts-m4-2-settings`)

- **Scope/branch:** `claude/alerts-m4-2-settings`, from main b85b42706
  (#98 merged). Plan `plans/alerts.md` M4.2, decisions 6 and 7, plus the
  dedupe-key digest scoped there after the review of #98.
- **Changes:**
  - **Settings:** `alert_profile_settings` and `alert_person_settings`
    (migration `1797600000000-alert-settings`);
    `settings-repository.ts` (SQL, sealed params);
    `settings-service.ts` (defaults, validation against the profile's own
    accounts, all-or-nothing changes, off resolves, on starts from then);
    `GET` and `PATCH /alerts/settings`; loot-core `alerts-settings-get` and
    `alerts-settings-set`.
  - **Sources:** `sources/balance-low.ts` (pure condition), `readers.ts`
    (`readLowBalances`, and `readProfileReports`, which runs only the
    types that are on). `transaction.large` takes its threshold and
    turned-on time from settings.
  - **Keys:** `plaid/vault.ts` gains `digest` (HMAC-SHA-256, HKDF key per
    context). `transaction.large` and `balance.low` keys are digests keyed
    per profile. Open alerts are found by their payloads, and alerts with
    the old plain keys carry on (architecture ledger L026).
  - **After the coordinator's decisions:** wallet accounts can be
    watched; an account no longer watched resolves its alert with
    `ended: 'unwatched'` ("No longer watched.") instead of deleting it
    (condition reports gain `ended`); L026 records the bound on legacy
    plain keys (about 37 days).
  - **After the review of #103:** turning a type off stamps its
    evaluation time and `apply` drops reports for types that are off (no
    reopen race); a resolved `balance.low` stores why (`recovered` with the
    balance, `unwatched`, `turned-off`) and the inbox words it so; corrupt
    settings read as defaults with one warning; `PATCH` queues an
    evaluation; `balance.low` resolves only above the threshold plus the
    larger of 5% and 25 units (`recoversAt`); the screenshot fixture
    matches what the server writes.
  - **Client:** the loot-core types; the inbox row for `balance.low`
    (account, balance in Mono with its sign, the threshold).
    "resolved just now" for an alert resolved under a minute ago, for
    every type (it read "resolved now ago").
  - **Docs:** ALERTS.md, L026, FINANCIAL_DATA, ROADMAP, plans/alerts.md
    progress, and a release note.
- **Checks:** see the PR. Every new behavior was red under a deliberate
  break before the final run: plain keys; an open alert re-keyed; the
  turned-on time ignored; the threshold setting ignored; large evaluated
  while off; no balance resolving; equal counting as low; off keeping
  alerts open; a resave moving the turned-on time; currency unchecked; a
  card watched; a refusal answered 500; a negative balance without its
  sign; the "just now" test red before its fix; unwatched alerts not resolved with the note (three breaks); a wallet refused; off not stamping the evaluation time; apply ignoring off; the off and recovered reasons not stored; corrupt settings throwing; warning every time; no enqueue; no margin; no 5%; and the client's band, recovered and turned-off wording.
- **Remaining:** M4.3 (the settings screen), M4.4 (`summary.daily`). M3
  waits on the owner's Bark answer.
