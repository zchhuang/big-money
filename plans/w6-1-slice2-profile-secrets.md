---
slug: w6-1-slice2-profile-secrets
status: in progress
created: 2026-12-08
---

# W6.1 slice 2 — per-profile, encrypted secrets for Actual's other connectors

## Purpose

SimpleFIN, GoCardless, Pluggy, Akahu and Enable Banking read server-wide
secrets that only the admin may set (`requireAdminSessionMiddleware`). Each
financial profile gets its own secrets instead, so every person can connect
their own banks and nobody reads another's.

## Decisions (user, 2026-12-08)

- Existing secrets move to their owners: server-wide ones to the server
  owner's personal profile, per-budget ones (SimpleFIN, Pluggy) to the budget
  owner's personal profile. Nothing has to be re-entered.
- Secrets are encrypted at rest with the server key (`PLAID_ENCRYPTION_KEY`),
  so these connectors need it, like Plaid.

## Design

- `profile_secrets(profile_id → profiles ON DELETE CASCADE, name, value,
  updated_at)`, PK `(profile_id, name)`; each value sealed under
  `["profile-secret-v1", profileId, name]`.
- `secretsService.get/set/reset/exists(name, …, profileId)` read and write the
  profile's row; the profile is required. No key: reading an empty store is
  null, writing or reading a stored value throws `profile-secrets-key-missing`.
- Routes: `requireProfileSessionMiddleware` (session + profile) replaces the
  admin gate on all five connectors and on `/secret`. `X-Actual-File-Id` no
  longer picks a secret scope.
- Enable Banking's in-memory pending/completed auths remember their profile;
  a poll from another profile finds nothing.
- Migration: move each connector's secrets as a group (never mix a pair from
  two sources); for one profile, server-wide wins over per-budget, then the
  lowest budget id. Rows with no owner, and a budget's rows when the budget is
  shared through `user_access`, are removed. Owners are decided once, at
  migration; without the key rows wait already given to a profile and a
  start with the key seals them. Atomic; idempotent.
- Client: one change in this slice: the SimpleFIN modal no longer clears a
  budget's own pair after saving shared credentials (a budget has none, and
  it would delete the token just saved). Slice 2b (done) opens the settings
  to every signed-in person, drops the per-budget choice and the "global"
  label, and renames the source to `profile` (screenshots in
  `docs/pr-evidence/connector-settings/`).

## Steps and checks

1. Store, sealing, migration. Check: unit tests (two profiles, wrong
   context, missing key, migration grouping, rerun, rollback).
2. `/secret` and the five connectors per profile. Check: two-profile deny
   tests per connector's secret read and write; Enable Banking auth owner.
3. Docs: PROFILES.md, USER_ACCOUNTS.md limits, ledger. Check: Definition of
   Done.
