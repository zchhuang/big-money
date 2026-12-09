---
slug: w6-1-profile-ownership
status: in-progress
created: 2026-12-08
---

# W6.1 — Financial profiles own bank data

## Purpose

Move ownership of bank connections and financial records from the person
(user accounts, L008) to a financial profile, so W6.2 can add households
without another re-key. Each budget keeps its own links, so one bank account
can feed several budgets (user decisions, 2026-12-08). Contract:
[PROFILES.md](../docs/big-money/PROFILES.md).

## Slices

### 1. Profiles, re-key and per-budget links (this branch)

- Profiles and membership tables; a personal profile per person, at sign-up
  and on first use.
  Check: `auth.test.ts` (every new account has one), `ownership-migration.test.ts`.
- Migration `1796976000000-profiles`: user → profile on Plaid and financial
  tables, mapped accounts → per-budget links, re-sealed values; atomic,
  idempotent, refuses without the key.
  Check: `ownership-migration.test.ts`, and the budget → user → profile chain
  in `user-ownership-migration.test.ts`.
- Profile and profile-budget middleware on `/plaid` and `/financial`.
  Check: deny tests in `plaid.test.ts` and `financial/router.test.ts` (foreign
  profile header, budget shared through `user_access`).
- Jobs owner check registered; deleting a person cancels their profile's jobs.
  Check: `services/user-service.test.ts`.

### 2. Per-profile secrets for Actual's other connectors

- Replace the admin-only gate (`requireAdminSessionMiddleware`) on SimpleFIN,
  GoCardless, Pluggy, Akahu and Enable Banking with secrets stored per profile.
  Check: two-profile deny tests per connector's secret read and write.

### 3. CLI feedback sidecar scope

- Add the signed-in **person, not the profile**, to the categorization
  feedback sidecar key (coordinator, 2026-12-09: no new server route, people
  and profiles are one-to-one today, corrections are personal). An unscoped
  file is claimed once by the first person who opens it.
  Check: CLI test with two people on one device.

## Progress

- [x] Design agreed with the user (2026-12-08)
- [x] Slice 1 merged (#18, follow-up #19)
- [x] Slice 2 merged (#21, follow-ups #22, #23)
- [x] Slice 3 (CLI feedback per person)
