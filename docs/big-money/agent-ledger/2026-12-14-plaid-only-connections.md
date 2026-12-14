# 2026-12-14 — Plaid is the only way to connect accounts (plaid-only-connections)

- **Task:** owner's decision of 2026-12-14: Big Money is positioned like
  Copilot Money, Plaid is the only provider, and Actual's own bank-sync
  machinery leaves the UI. Branch `claude/plaid-only-connections`.
- **Changes:**
  - Bank Sync became **Connections** (nav id `connections`, routes
    `/connections` and `/settings/connections`). `/bank-sync/*` and
    `/settings/bank-sync` redirect, keeping the query (alerts link with
    `?connection=`). A saved sidebar menu or start page with `bank-sync` is
    read as `connections` (`sidebarMenu.ts`).
  - The page is the Plaid connection list with one primary "Connect an
    account" button. When the server cannot connect accounts it now says why
    instead of hiding: `plaid-not-configured` names the server owner and links
    to `docs/big-money/PLAID.md` (`ConnectionsUnavailable.tsx`;
    `useBankConnections` returns `unavailableReason`). Secondary: "Add an
    account by hand" and where to import a bank file (`ManualAccountActions`).
  - Add account offers "Connect an account" (to Connections) or "Add an
    account by hand"; no provider choice and no "Link account" mode.
  - Account header: the refresh button shows only for accounts mapped from
    Plaid and reads "Refresh"; `useSyncAndDownloadMutation` runs
    `financial-sync` only, no longer Actual's connector download. The account
    menu's "Link account" is gone; "Unlink account" stays only for an account
    still on Actual's sync (`isOnActualBankSync`).
  - Automatic updates: `useAutomaticBankSync` ran only when an account had
    Actual's `bank` link, so it never applied Plaid data; nothing scheduled
    applies Plaid data to the budget today (the server's jobs refresh Plaid
    into the financial store; the budget applies it on Refresh).
  - Deleted (UI only): `BuiltInProviders`, `useBuiltInBankSyncProviders`,
    `AutomaticSyncSettings`, `useAutomaticBankSync`, `bankSyncInterval`,
    `bankSyncUtils`, the Actual linked-accounts table (desktop and phone) and
    the phone bank-sync account edit page. The Enable Banking and Akahu
    toggles left Experimental.
  - Kept but unreachable: the GoCardless, SimpleFIN, Pluggy.ai and Enable
    Banking setup modals, `select-linked-accounts`, `synced-account-edit`, and
    all sync-server and loot-core provider code.
- **W2.3 (`claude/w2-3-replace-actual-sync`):** nothing hidden here depends on
  it; the owner dropped it (never pushed), and ROADMAP marks it dropped.
- **Checks:** see the PR's Testing section for the commands and results.
- **Limits:** live Plaid Link was not driven (no Plaid keys on the dev or e2e
  servers); the connected list and mapping UI are covered by the existing
  `BankConnections.test.tsx` fixtures.
