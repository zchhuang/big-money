---
slug: user-accounts
status: in-progress
created: 2026-12-07
---

# User Accounts (W6.1a)

## Purpose

Big Money inherited Actual's onboarding. You choose a sync server or "Don't use a server", then sign
in with one shared server password. Server data is scoped by budget file. The user wants a plain
sign-up and log-in, with no server step and everything owned by the signed-in user. When this is
finished, each person has their own login and password. Their budgets, bank connections and
financial records belong to them, and no other account can read or change them, including the
first one.

## Requirements

- "A simpler flow, there is no sync server, it should be a simple sign up / login flow and
  everything needs to be user based."
- No server-choice step and no visible "Don't use a server" mode.
- Sign-up and log-in per user. Budgets, bank connections (Plaid Items) and financial records are
  owned by the user.
- Chosen on 2026-12-07:
  - **Built-in accounts (approach A):** our own login and password, not a login provider and not
    desktop-only profiles.
  - **One locally hosted server:** at a fixed address. The web and desktop apps both use it.
  - **Bank data per user:** one bank link serves any of the user's budgets.
  - **Password reset by server command:** no email verification, no sharing, and the demo stays a
    developer-only path.

## Decisions

1. **Where credentials live.** Decision: a new `user_credentials` table (user id, normalized
   login, argon2id hash), managed by a new `src/auth/` module in the sync server. Trade-off:
   upstream's `auth` table holds one shared password for the whole server. Reusing it would mean
   rewriting upstream code. A separate table keeps our change additive.
2. **Legacy sign-in.** Decision: `/account/login` takes an email and password only; the shared
   password, header and OpenID sign-in are gone. `/account/bootstrap` answers
   `410 legacy-login-disabled`, and the admin user directory (`/admin`) and `/openid` routes are not
   mounted. `needs-bootstrap` reports `multiuser: false`, so the client hides Actual's user
   directory, access sharing and OpenID settings. Trade-off: departs from upstream behavior. Leaving them on would let
   anyone set a shared password on a fresh server and act as the anonymous admin. The code
   behind `/admin` and `/openid` (`app-admin.js`, `app-openid.ts`, `accounts/openid.ts`) stays in
   the tree to keep upstream merges small, but nothing mounts it. The `reset-password`,
   `enable-openid` and `disable-openid` scripts are removed: `disable-openid` deleted every named
   user, which would now delete every account's bank data.
3. **Who can reach data.** Decision: a file is reachable by its owner, or by a user listed in
   `user_access`. The admin role no longer bypasses this in `canAccessActiveFile`, `FilesService`
   or `app-sync`. `getUserAccess` still takes an admin flag, but its only caller is the unmounted
   `/admin` router. Nothing can add `user_access` rows any more. Trade-off: the
   first user is still `ADMIN` for server settings, but cannot read others' budgets.
4. **Sessions.** Decision: a random 32-byte token. The `sessions` table stores only its SHA-256
   hash, and the session expires after 30 days, renewing on use. Logout deletes the session, and
   changing or resetting the password deletes all of that user's sessions. Trade-off: every
   existing session is signed out once at upgrade.
5. **Passwords.** Decision: at least 12 characters, no composition rules, argon2id (the existing
   options), and the same `invalid-login` answer for an unknown login and a wrong password. An
   unknown login still runs a hash check, so timing doesn't reveal which logins exist. The auth
   rate limiter applies to sign-up and log-in. Sign-up still answers that an email is taken, so
   it can confirm an email has an account; the rate limiter slows that down, and on one
   household's server this is accepted.
6. **Bank data ownership.** Decision: `plaid_items`, `plaid_link_sessions` and every
   `financial_*` table are keyed by `user_id` instead of `file_id`. A financial account is mapped
   to one Actual account in one budget (`actual_file_id`, `actual_account_id`). A budget's ledger
   plan covers the accounts mapped to it, plus unmapped ones, which are held as before. An
   acknowledgement for a transaction mapped to another budget is refused. `/plaid` routes need a session
   but no budget; `/financial` routes still require an accessible active budget for its context.
   Trade-off: a schema and ciphertext migration, because encryption contexts change from file to
   user. Rejected: keeping file keys and only checking the owner, which links each bank once per
   budget.
7. **Migration.** Decision: the anonymous user (`user_name ''`) that owns today's data becomes the
   first account. The first sign-up must give the old server password once, and keeps the same
   user id. Plaid and financial rows move to the owner of their file, and their ciphertexts are
   re-sealed with `PLAID_ENCRYPTION_KEY`. The migration fails, and changes nothing, if such rows
   exist and the key is missing. Trade-off: the upgrade needs the key in its environment.
8. **Client.** Decision: the server address comes from the build
   (`REACT_APP_BIG_MONEY_SERVER_URL`), falling back to the page's own origin, or to
   `http://localhost:5006` in the desktop app. The app shows Log in and Sign up instead of server
   setup. Local budget copies record the account that created, downloaded or first opened them
   (`accountUserId` in `metadata.json`); the budget list shows only the signed-in account's copies,
   and opening another account's copy fails as `budget-not-found`. Copies with no owner go to the
   next account that signs in. Budgeting without a server, the demo and the server-choice screen
   stay for the dev build and Playwright runs only (`isLocalModeAllowed`), which is how the existing
   e2e suite keeps running; a production build that cannot reach its server shows an error.
   Trade-off: hiding a local copy is not encryption; anyone with access to the device can read it.
   Rejected: a separate `/dev/local` route, which would have meant changing every e2e test's entry
   point.
9. **Password reset.** Decision: `yarn workspace @actual-app/sync-server run reset-user-password
   <email>` prompts for a new password on the server machine and ends every session of that user.

## Milestones

### 1. Accounts and sessions on the server

- Change: `src/auth/` (models, repository, service, router) with sign-up, log-in, log-out, change
  password, and status. Hashed, expiring sessions. Legacy sign-in disabled.
- Acceptance: deny paths are covered (wrong password, unknown login, duplicate login, short
  password, expired or deleted session, rate limit, a legacy route).
- Verification: `yarn workspace @actual-app/sync-server run test src/auth`

### 2. Ownership without an admin bypass

- Change: file access checks drop the admin bypass, and `/admin` is unmounted.
- Acceptance: user B cannot list, download, sync, rename or delete user A's file, even as ADMIN.
- Verification: the sync-server tests for app-sync and the middlewares.

### 3. Bank data per user

- Change: a migration re-keys Plaid and financial data by user. The repository and service use
  `userId` and map accounts per budget.
- Acceptance: B cannot see A's Items or accounts. A's account mapped in budget 1 is absent from
  budget 2's plan. The migration re-seals and round-trips old data.
- Verification: the plaid, financial and migration tests.

### 4. Client sign-up and log-in

- Change: Log in and Sign up screens, a fixed server URL, per-user local budget lists, and local
  mode limited to development and Playwright.
- Acceptance: a new visitor signs up, sees an empty budget list, creates a budget, logs out, and a
  second user does not see it.
- Verification: the e2e `accounts-auth.test.ts` in Docker per `running-vrts`.

## Limits

- No email verification, no self-service reset, and no sharing. `user_access` rows from Actual's
  OpenID mode still grant access, and nothing creates new ones.
- Server-wide bank-sync secrets inherited from Actual (GoCardless, SimpleFIN, Pluggy, Akahu and
  Enable Banking) are not per user, so their routes and their global secrets are admin-only: the
  first account. Big Money uses Plaid; those connectors need their own decision before anyone
  else uses them.
- Outside the dev build, the app reopens the last budget at startup only when an account is
  signed in on the device.
- A server that used OpenID, or that has a login method but no shared-password user to claim,
  cannot be upgraded by signing up: sign-up answers `needs-operator`, so a stranger cannot become
  its admin. There is no migration path for it yet; start a fresh server.
- Sign-up limits failed attempts per address (5 per 15 minutes, counted apart from log-in and
  password changes). Successful sign-ups are not limited.
- Rolling back the migrations is not supported. The down migration drops the accounts, and the
  server then has no way to sign in. Restore a backup of the server data instead.
- Local copies of budgets on a shared device are hidden from other users, not encrypted.
