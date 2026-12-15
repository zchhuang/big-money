# 2026-12-15 — Alert settings without Plaid (alerts-settings-no-plaid)

- **Task:** the gap reported on #109: on a server with its vault key and no
  Plaid (backups only), `/alerts/settings` answered 503, so Settings could
  not load Phone notifications. Branch `claude/alerts-settings-no-plaid`.
- **Changes:** `app.ts` opens alert settings with the vault key
  (`alertsVaultKey`), as the inbox and phones already did. Without Plaid the
  profile has no accounts, so a low-balance limit is refused as before. No
  client change. ALERTS.md and two stale router comments corrected.
- **Tests:** `src/alerts-without-plaid.test.ts` drives the assembled app with
  Plaid off: settings load and save, a phone is added and listed, a limit on
  an unknown account is refused, and everything is off without the key. The
  settings test and the limit test fail on the old code.
- **Checks:** see the PR.
- **Not verified:** the section in a running app (opening the app needed an
  approval on the owner's computer).
