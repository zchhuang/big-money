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
| CLI categorization feedback (model input)      | Person, per budget, device  | Local sidecar keyed by server URL, sync ID and user ID             |
| Inherited connector secrets (SimpleFIN, …)     | Profile                     | `profile_secrets(profile_id, name)`, sealed                        |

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
- Actual's other bank-sync connectors (SimpleFIN, GoCardless, Pluggy, Akahu,
  Enable Banking) and `/secret` use the profile middleware, which also runs
  the rest of the request inside the profile's scope (`profiles/request-scope.ts`)
  for connector code that reads secrets far below its router. Outside a scope
  `secretsService` refuses: no profile, no secret. `X-Actual-File-Id` no longer
  chooses whose secrets a connector uses.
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

## Connector secrets

Each profile has its own secrets for Actual's other bank-sync connectors, in
`profile_secrets`, each sealed with the server key under
`["profile-secret-v1", profileId, name]` (`profiles/secrets.ts`). So these
connectors need `PLAID_ENCRYPTION_KEY` like Plaid: without it `/secret`
answers 503 `secrets-key-missing` and nothing is stored. Any signed-in person
configures and uses their own; nobody reads or changes another's, admins
included. Enable Banking's bank callback has no session, so the profile that
started an authorization is remembered with its state; only that profile can
poll or complete it, and the callback finishes it with that profile's secrets.
Deleting a budget leaves its owner's secrets, which serve their other budgets.
SimpleFIN and Pluggy status answers `source: 'profile'` when the profile's
secrets are set. The app offers every provider's setup to anyone signed in,
saves without a budget, and says the credentials are the person's own; it no
longer offers "for this budget only" or labels credentials "global" (slice
2b). An app from before 2b, talking to this server, labels configured SimpleFIN
or Pluggy credentials "this budget only", which is wrong but harmless.

Migration `1797019200000-profile-secrets` decides once where each old secret
goes, and nothing decides again later. The user decided that old secrets move
to their owners (2026-12-08):

- Server-wide secrets go to the server owner's personal profile. Every admin
  could use them before; now one person holds them. With several owners: the
  first with a name (one who can sign in, not the anonymous owner from the
  shared-password days), then the first created.
- A budget's own (SimpleFIN, Pluggy) go to that budget owner's profile.
- A connector's secrets move as one credential, never mixed: for one
  profile, server-wide first, then the lowest budget id. The others are
  removed (superseded).
- Secrets with no existing owner (no server owner, a budget without one, or
  an owner who no longer exists) are removed, so a later owner of the budget
  never inherits them.
- A budget's own secrets are also removed when the budget has `user_access`
  grants to anyone else. This is a conservative choice, not a fix for a known
  path: `checkFilePermission` was always owner-only, so collaborators never
  wrote them.

The old rows record no author, so the owner rule is an accepted residual. A
budget's own secrets could have been written by someone other than its owner:
an admin, on any budget (upstream allowed `isAdmin ||`); a previous owner,
because `updateFileOwner` and `transferAllFilesFromUser` never cleared
`name:<fileId>` rows; and, upstream, any signed-in person through Enable
Banking `/configure`. None of this is new exposure: the owner could already
use that credential on that budget.

Startup logs how many were removed and why; their owners enter them again if
needed. Without the key the server still starts: each secret already given to
its profile waits in `profile_secrets_waiting`, unsealed as it was stored
before, and the first start with the key seals it (`sealWaitingSecrets`, from
`run` in `app.ts`) without looking up owners again. A secret the profile set
in the meantime is kept. Before sealing, the key must open what the server
already sealed: the oldest profile secret and the oldest Plaid access token,
each when there is one. A valid but different key would seal the secrets
where nothing could open them, so they keep waiting and startup logs an
error. While they wait, saving a secret with a key that fails this check is
refused (`/secret` answers 503 `secrets-key-mismatch`), so a value sealed with
the wrong key never passes for the right one. The migration changes
nothing on failure, and a rerun changes nothing. Rolling it back is refused
while any profile has secrets, sealed or waiting. Deleted rows of the old
plaintext `secrets` table, and of `profile_secrets_waiting` once sealed, can
stay in the database file's free pages until SQLite reuses them or the
operator runs `VACUUM`.

Saving a new SimpleFIN setup token drops the access key claimed from the old
one, so the next sync claims the new token. The app no longer clears a
budget's own SimpleFIN pair after saving shared credentials, since there is
none. Enable Banking forgets an authorization once its result is collected,
or 30 seconds after it finishes, and after an hour at most.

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
accounts. An acknowledgement that still meets another profile's link answers
409 (`financial-transaction-already-mapped`), never a raw database error. A
mapping does not: several accounts, of one profile or of profiles that held the
budget at different times, may share an Actual account (since 2026-12-09,
[FINANCIAL_DATA.md](FINANCIAL_DATA.md#several-accounts-in-one-actual-account)). Local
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
secrets of Actual's other bank-sync connectors are per profile since W6.1
slice 2, so an admin cannot use or read another person's either.

## Not yet built

- Households, invitations to a profile, profile switching in the app, and
  roles beyond `owner`: see [W6.2 plan](../../plans/w6-2-sharing.md).

## Limits

- Owner changes made while #18 was on main without #19 could have left links
  behind; none were, because #18 was never deployed or released before #19
  merged (coordinator, 2026-12-08), so no cleanup migration exists.
- The server holds the key that seals profile data and secrets: this protects
  against moved or copied rows, not against the server's operator.
- CLI categorization feedback belongs to the signed-in **person, not the
  profile**: corrections are personal, and the CLI cannot name a profile. A
  feedback file written before this (no person in its key) goes to the first
  person who opens that budget's feedback with the CLI, once; anyone else on
  the device starts empty. Whether household members share corrections is a
  W6.2 question.
