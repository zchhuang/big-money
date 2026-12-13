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
  sign; the "just now" test red before its fix.
- **Remaining:** M4.3 (the settings screen), M4.4 (`summary.daily`). M3
  waits on the owner's Bark answer.
