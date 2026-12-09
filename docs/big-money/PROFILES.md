# Profiles, Ownership, and Scope (W6)

This contract says who owns each Know Thy Wealth record and how every query is
limited to its owner. It is the W6.1 model the user chose on 2026-12-08, built
on the per-user accounts of [USER_ACCOUNTS.md](USER_ACCOUNTS.md). Code:
`packages/sync-server/src/profiles/`, the shared middleware in
`src/util/middlewares.ts`, and the `plaid/` and `financial/` repositories.

## Entities

| Entity            | What it is                                                                 | Stored as                                    |
| ----------------- | -------------------------------------------------------------------------- | -------------------------------------------- |
| Person            | Someone who signs in (USER_ACCOUNTS.md).                                   | `users.id`                                   |
| Financial profile | Whose money it is. W6.1 gives each person exactly one personal profile.    | `profiles` (`personal_user_id` is unique)    |
| Membership        | Which people may act for a profile, and in what role (W6.1: `owner` only). | `profile_members(profile_id, user_id, role)` |
| Budget            | An Actual budget file: a ledger built from some of a profile's accounts.   | `files`, owned by `files.owner`              |
| Financial account | A canonical bank, card or brokerage account.                               | `financial_accounts(profile_id, id)`         |
| Portfolio group   | A named set of a profile's investment accounts (W5, not built yet).        | Planned: keyed by `profile_id`               |

A person reaches a profile only through membership, and only while their
account is enabled. A budget belongs to the personal profile of its owner:
W6.1 derives this (`profileHoldsBudget` in `profiles/repository.ts`, the one
place the rule lives) rather than storing it. W6.2 adds an explicit column when
a budget can belong to a household.

## Who owns each record

| Record                                         | Owner or scope              | Where                                                              |
| ---------------------------------------------- | --------------------------- | ------------------------------------------------------------------ |
| Plaid Item, access token, metadata             | Profile                     | `plaid_items.profile_id`                                           |
| Plaid provider records and webhook events      | Profile, through their Item | `plaid_records`, `plaid_webhook_events` (FK to the Item)           |
| Link session                                   | Profile                     | `plaid_link_sessions.profile_id`                                   |
| Connection health (W1)                         | Profile                     | Planned: `profile_id` on the row, FK to `profiles`                 |
| Background jobs and schedules (W8)             | Profile                     | `jobs.owner_kind = 'profile'`, `owner_id` (JOBS.md)                |
| Canonical accounts, transactions, observations | Profile                     | `financial_*` tables keyed by `profile_id`                         |
| Account mapping and import start date          | Budget, within the profile  | `financial_account_links(file_id, profile_id, account_id)`         |
| Budget row for a transaction, removal applied  | Budget, within the profile  | `financial_transaction_links(file_id, profile_id, transaction_id)` |
| Rules, categories, schedules, recurring series | Budget                      | Inside the Actual budget file (CRDT), so they follow its access    |
| Saved reports and filters                      | Budget                      | Inside the budget file                                             |
| CLI categorization feedback (model input)      | Budget, on one device       | Local sidecar keyed by server URL and sync ID (CATEGORIZATION.md)  |
| Inherited connector secrets (SimpleFIN, …)     | Server-wide, admin only     | `secrets`; decided to become per profile (next W6.1 slice)         |

One bank link serves every budget of its profile, and one account can fill an
Actual account in several budgets. Each budget keeps its own mapping, import
start date, budget rows and acknowledged removals, so a budget never sees or
writes another budget's rows. Within one budget, an account maps to one Actual
account, an Actual account takes one financial account, and a transaction has
at most one budget row.

## How requests are scoped

- `requireProfileMiddleware` (after `validateSessionMiddleware`) sets
  `res.locals.profileId`: the profile named in `X-Actual-Profile-Id` when the
  person is an enabled member of it, otherwise their personal profile (created
  on first use). Any other profile or a malformed id answers 403
  `profile-access-denied`, without saying whether it exists.
- `requireActiveFileMiddleware` checks Actual's file access (owner or an
  inherited `user_access` row) and sets `res.locals.fileId`.
- `requireProfileBudgetMiddleware` requires that budget to be the request's
  profile's, or answers 403 `budget-not-in-profile`. A budget shared through
  `user_access` opens as a file but never opens its owner's bank data.
- `/plaid` uses the profile middleware only. `/financial` uses all three,
  because every route reads or writes one budget's links.
- `createFinancialStore(db, vault, profileId)` and the Plaid store put the
  profile in every statement; the financial service checks the budget again.
  No query reads by an Item or record id alone.
- Jobs and webhooks have no session. A webhook looks its Item up and takes the
  Item's `profile_id`; a job carries `{ kind: 'profile', id }` and builds its
  stores from that, never from the payload. The jobs framework runs
  `profiles.isActive` before every attempt (registered in `app.ts`): a profile
  with no enabled owner gets no runs.

## Encryption

Each sealed value's authenticated context binds its owning profile and its
record identity (`sealContext` in `plaid/store.ts`, `financialContext` in
`financial/repository.ts`). A value copied to another profile's row fails to
open. Plaid's `client_user_id` is a hash of the profile id, so an Item
linked before profiles gets a new one the next time it is updated through Link;
Plaid does not tie an Item to it. The server holds the key, so this protects against moved rows, not
against the person operating the server.

## Creation and deletion

Sign-up creates the personal profile in the sign-up transaction, and the
middleware creates one on first use for an account made any other way.
Deleting a person deletes their personal profile, its membership, and every
connection, record and link it owns, and cancels the jobs of both the person
and the profile (`deleteUser` in `services/user-service.ts`). Deleting a budget
(a soft delete) keeps its link rows, which no request can reach afterwards.
Changing a budget's owner (`updateFileOwner`, `transferAllFilesFromUser`)
drops, in the same transaction, the links of every profile that no longer
holds it (`dropFormerHolderLinks` in `financial/repository.ts`): their
accounts wait there as unmapped, and the new owner can map the same Actual
accounts. A mapping or acknowledgement that still meets another profile's
link answers 409 (`financial-actual-account-already-mapped`,
`financial-transaction-already-mapped`), never a raw database error. Local
deletion does not revoke Plaid access or billing; disconnect the Item first.

## Migration from user-keyed storage

Migration `1796976000000-profiles` (`profiles/ownership-migration.ts`) runs
after user accounts' `1796889600000-bank-data-per-user`. In one transaction it
creates the profile tables, gives every person a personal profile, moves each
Plaid and financial row from its user to that user's profile, turns each
mapped account into a link for its budget (with its budget rows and
acknowledged removals) when the profile holds that budget, and re-seals every
value under its new context. A mapping into a budget someone shared through
`user_access`, or into a deleted budget, is dropped and the account waits
there as unmapped. It needs `PLAID_ENCRYPTION_KEY` only when there are rows to move and refuses to
run without it; any failure changes nothing. Running it again on moved tables
only gives profiles to people who lack one. Rolling it back works only on an
empty store, because a profile's links to several budgets do not fit one
mapping per account.

## Administrator access (audit, 2026-12-08)

User accounts removed the inherited admin bypass on budget files
(`canAccessActiveFile`, `FilesService.find`, the owner check, per-file
secrets). Admins keep managing people and the server; since W6.1 an admin
cannot reach another profile's bank data through `/plaid` or `/financial`. The
routes and server-wide secrets of Actual's other bank-sync connectors are still
admin-only (`requireAdminSessionMiddleware`) until they become per profile.

## Not yet built

- Per-profile secrets for inherited connectors (next W6.1 slice).
- A profile scope in the CLI feedback sidecar key, so two people on one device
  do not share it.
- Households, invitations to a profile, profile switching in the app, and
  roles beyond `owner`: see [W6.2 plan](../../plans/w6-2-sharing.md).
