# 2026-12-20 — Remove Actual's old bank-sync providers (ai/remove-actual-bank-sync)

- **Task:** the owner chose on 2026-12-20 to delete the GoCardless, SimpleFIN,
  Pluggy.ai, Enable Banking and Akahu code that L028 (2026-12-14) had kept
  unreachable. Companion to PR #224 (docs site, PR screenshots, Android).
- **Removed:**
  - sync-server: the five `src/app-*` connector routers and their tests,
    `util/payee-name.ts`, `util/title/`, `util/hash.ts`, `util/mutex.ts`, the
    `simplefinAllowedNetworks` config and its `ipNetworks` format, the
    SimpleFIN token special case in `/secret`, `bank-sync-access.test.ts`, and
    the `akahu`, `pluggy-sdk`, `jws`, `date-fns` dependencies.
  - loot-core: provider link/status/setup handlers, `accounts-bank-sync`,
    `simplefin-batch-sync`, `syncAccount` and the provider downloaders,
    `accounts/link.ts`, the provider model types, provider server URLs,
    `api/bank-sync`, `getBankSyncError`, the `enableBanking` and
    `akahuBankSync` feature flags, and the GoCardless mock fixture.
  - desktop-client: the setup and link modals, `SelectLinkedAccountsModal`,
    `/gocardless/link` and `/enablebanking/auth_callback`, the link and old
    sync mutations, and their hooks and helpers.
  - api/cli: `runBankSync` and `actual server bank-sync`.
- **Kept on purpose:** "Unlink account" (`account-unlink`, now without the
  GoCardless remote removal, whose route is gone) and `isOnActualBankSync`;
  `SYNC_PROVIDERS` and the DB fields of old linked accounts; the provider
  `SecretName`s and `CONNECTOR_SECRETS` groups, which the profile-secrets
  migration still uses; `syncStatus.ts` messages for old accounts; the
  reconcile/match code Plaid's `financial-sync` uses.
- **Docs:** ROADMAP, ARCHITECTURE_LEDGER L028, PLAID, PROFILES, USER_ACCOUNTS
  and the sync-server guide now say the code is removed.
- **Checks:** see the PR's Testing section.
