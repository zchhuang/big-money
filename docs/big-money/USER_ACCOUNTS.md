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
- Chosen on 2026-12-08: **first account, then invites.** The first sign-up claims the server and
  becomes its owner. After that, sign-up is closed, and the owner adds each person with an invite
  or an operator command.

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
   changing or resetting the password deletes all of that user's sessions and
   [read-only keys](ASSISTANT_ACCESS.md). Trade-off: every
   existing session is signed out once at upgrade.
5. **Passwords.** Decision: at least 12 characters, no composition rules, argon2id (the existing
   options), and the same `invalid-login` answer for an unknown login and a wrong password. An
   unknown login still runs a hash check, so timing doesn't reveal which logins exist. The auth
   rate limiter applies to sign-up and log-in. Once the server has an owner, sign-up checks the
   invite before the email, so only someone holding a valid invite can learn that an email is
   taken (decision 10).
6. **Bank data ownership.** Decision: `plaid_items`, `plaid_link_sessions` and every
   `financial_*` table are keyed by `user_id` instead of `file_id`. A financial account is mapped
   to one Actual account in one budget (`actual_file_id`, `actual_account_id`). A budget's ledger
   plan covers the accounts mapped to it, plus unmapped ones, which are held as before. An
   acknowledgement for a transaction mapped to another budget is refused. `/plaid` routes need a session
   but no budget; `/financial` routes still require an accessible active budget for its context.
   Trade-off: a schema and ciphertext migration, because encryption contexts change from file to
   user. Rejected: keeping file keys and only checking the owner, which links each bank once per
   budget. Superseded on 2026-12-08: a financial profile now owns this data and each budget keeps
   its own links, so one account can feed several budgets ([PROFILES.md](PROFILES.md)).
7. **Migration.** Decision: the anonymous user (`user_name ''`) that owns today's data becomes the
   first account. The first sign-up must give the old server password once, and keeps the same
   user id. Only a server that still signs in with that password can be claimed: its password row
   is active and no OpenID login was ever configured. Stock Actual keeps the password row
   (inactive) and the shared user when OpenID is enabled, but the data then belongs to OpenID
   users, so such a server answers `needs-operator` (`upgrade-from-actual.test.ts`). Plaid and financial rows move to the owner of their file, and their ciphertexts are
   re-sealed with `PLAID_ENCRYPTION_KEY`. The migration fails, and changes nothing, if such rows
   exist and the key is missing. Trade-off: the upgrade needs the key in its environment.
8. **Client.** Decision: on the web the server is the page's own origin, since the server serves
   the web app; the desktop app uses the build's `REACT_APP_BIG_MONEY_SERVER_URL`, or
   `http://localhost:5006`. The app shows Log in and Sign up instead of server setup. Local budget copies record the account that created, downloaded or first opened them
   (`accountUserId` in `metadata.json`); the budget list shows only the signed-in account's copies,
   and opening another account's copy fails as `budget-not-found`. Copies with no owner go to the
   next account that signs in. There is no budgeting without a server: an app that cannot reach
   its server shows an error, which in a dev build names `yarn start:server-dev`. A browser or
   desktop app left in local mode from before (Actual's "Don't use a server") is not signed in
   until it knows its server, so it gets Log in; its local budgets with no owner go to the next
   account that signs in there. The backend points at the app's server as it starts, before it
   answers anything: on the web the page's origin, in the desktop app the server it was built
   with (the same `REACT_APP_BIG_MONEY_SERVER_URL` as its window). A device
   that stored another server drops that server's session unsent and its owner logs in again.
   Trade-off: hiding a local copy is not encryption; anyone with access to the device can read
   it.
   Decided (user, 2026-12-12): Big Money is self-hosted. The app always talks to the one server
   its owner runs. Local mode, `/dev/local`, `/dev/server`, the welcome screen with "Try the
   demo" and the server-choice screen are removed (self-hosted PR 1).
   The e2e suite already runs against real servers (2026-12-12): each run starts its own on
   temporary data, signs up an owner, and each test signs in and opens `/dev/demo`, which makes
   the demo budget and saves it on the server (dev and e2e builds only).
9. **Password reset.** Decision: `yarn workspace @actual-app/sync-server run reset-user-password
   <email>` prompts for a new password on the server machine and ends every session of that user.
10. **Who can sign up.** Decision (user, 2026-12-08): the first sign-up claims the server (taking
    over the legacy user with the old password if there is one) and becomes the owner, the
    `ADMIN` role. Once any account exists, `/account/signup` answers `403 invite-required`
    without an invite, and `403 invalid-invite` for an unknown, used or expired one, before it
    looks at the email or hashes the password. This covers the legacy-claim path too, and a
    server that used OpenID still answers `needs-operator` with or without an invite. An invite is
    a random 32-byte token; the `invites` table stores only its SHA-256 hash, who made it, when it
    expires (7 days by default, 90 at most) and who used it. An invite counts only while its
    creator is an enabled admin (an operator's invite has no creator and always counts), so
    disabling or demoting the owner ends their invites. The operator ends every unused invite with
    `revoke-invites`. Creating invites is limited to 20 per 15 minutes per address. The Sign up
    screen drops `?invite=` from the address after reading it, and the web app sends
    `Referrer-Policy: no-referrer`. The account is created and the
    invite marked used in one transaction that re-checks it, so an invite admits one account even
    when two sign-ups race. A sign-up that fails for another reason (a taken email) leaves the
    invite unused. The owner creates invites from the server menu (**Invite someone**, which shows
    the code and a `/signup?invite=` link) or `POST /account/invites`; the operator runs
    `yarn workspace @actual-app/sync-server create-invite [days]`. Invited accounts are `BASIC`
    and see only their own budgets and bank data. Rejected: open sign-up (a stranger reaching the
    server could create an account and spend the server's Plaid usage) and an email allow-list
    (it needs the owner to know addresses in advance and still lets anyone claim a listed one).
11. **After signing in** (2026-12-11). Decision: the account home opens the budget instead of a
    welcome screen. With no budget it makes one named "My budget" (`FIRST_BUDGET_NAME`) and opens
    it; with exactly one it opens or downloads it; with several, or offline, or a broken copy, it
    shows the budget list. It creates a budget only when the server's list of budgets loaded and
    is empty; a list that failed to load shows the budget list instead. Only a sign-in auto-opens: Log in and Sign up set a one-shot flag
    (sessionStorage) that the home uses up on its first decision, even one that fails. Reaching the home any other way
    (a new tab, "Switch file", coming back online) shows the list; a new tab still reopens the
    last budget as before. If opening fails, the list shows with the error. The list offers
    "Create new file" but not importing or test files. Sign out returns to Log in.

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
- Acceptance: a new visitor signs up and has a budget (since milestone 6, made for them), logs
  out, and a second user does not see it.
- Verification: the e2e `accounts-auth.test.ts` in Docker per `running-vrts`.

### 5. Invite-only sign-up after the first account

- Change: an `invites` table (migration `1796932800000-invites.ts`), invite checks in `signUp`,
  `POST /account/invites` for the owner, the `create-invite` script, an invite field on Sign up,
  and the owner's **Invite someone** screen.
- Acceptance: a second sign-up without an invite is refused, and only one of two simultaneous
  first sign-ups wins; a valid invite creates a `BASIC` account once; a used, expired, unknown or
  revoked invite, or one whose creator was disabled or demoted, is refused; only the owner can
  create invites;
  a stranger without an invite cannot get a session for `/plaid` or `/financial`.
- Verification: `src/auth/auth.test.ts` (invites), `src/bank-sync-access.test.ts` (server-cost
  routes; removed with Actual's bank-sync connectors on 2026-12-20), `src/upgrade-from-actual.test.ts`, and the e2e `accounts-auth.test.ts`.

### 6. Straight into the budget (2026-12-11)

- Change: the account home (`AccountHome.tsx`, `accountHomeChoice.ts`), no welcome screen, demo
  or import on the account path. (The dev-only `/dev/local` and `/dev/server` routes added here
  were removed with local mode, self-hosted PR 1.)
- Acceptance: a new account lands in "My budget" after Sign up; a closed budget shows the list;
  two budgets show the list after Log in; no "Try the demo" anywhere on the account path.
- Verification: `accountHomeChoice.test.ts`, `subscribe/accountServer.test.ts`, and the e2e
  `accounts-auth.test.ts`.

## Limits

- No email verification, no self-service reset, and no sharing. `user_access` rows from Actual's
  OpenID mode still grant access, and nothing creates new ones.
- Bank-sync secrets inherited from Actual (GoCardless, SimpleFIN, Pluggy, Akahu and Enable
  Banking) were server-wide and admin-only here; since W6.1 slice 2 each financial profile has
  its own, sealed with the server key ([PROFILES.md](PROFILES.md#connector-secrets)).
- Outside the dev build, the app reopens the last budget at startup only when an account is
  signed in on the device.
- A server that uses or once used OpenID (even if it started with the shared password), or that
  has a login method but no active shared password and user to claim, cannot be upgraded by
  signing up: sign-up answers `needs-operator`, so a stranger cannot become
  its admin. There is no migration path for it yet; start a fresh server.
- Sign-up limits failed attempts per address (5 per 15 minutes, counted apart from log-in and
  password changes), including refused invites. Successful sign-ups are not limited.
- Invites cannot be listed or revoked one at a time; `revoke-invites` ends all unused ones. The owner role cannot be
  handed to another account.
- Rolling back the migrations is not supported. The down migration drops the accounts, and the
  server then has no way to sign in. Restore a backup of the server data instead.
- Local copies of budgets on a shared device are hidden from other users, not encrypted.
