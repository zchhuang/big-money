---
slug: w6-2-sharing
status: deferred
created: 2026-12-08
---

# W6.2 — Additional users, households, and sharing

## Status: deferred (2026-12-09)

The user decided: "Don't worry about sharing or roles too much, just leave the
possibility open to share and keep users separate". Nothing in this plan is
being built now. What keeps sharing possible without more work:

- A profile, not a person, owns bank data, and people reach it through
  `profile_members(profile_id, user_id, role)`. A shared profile is a second
  member row; no re-key or data move.
- Every repository statement is scoped by `profile_id`, every route resolves
  the profile through `requireProfileMiddleware`, and jobs run as
  `{ kind: 'profile', id }`, so the checks a shared profile needs are already
  in place.
- Today each person has exactly one personal profile and no route adds a
  member, so users stay separate.

The decisions below stay open until the user picks sharing up again.

## Purpose

W6.1 gives every person one private financial profile and enforces it on every
server route and job. W6.2 lets more than one person use the same server
safely and, when they choose, share. Two test users must use independent
profiles with no leakage, and intentional sharing must follow documented roles
(ROADMAP W6). This is a plan only; nothing here is built.

## Requirements

- Invitation into a profile. Sign-up, log-in and recovery are the accounts
  work (USER_ACCOUNTS.md), and W6.2 reuses its `invites` table rather than
  adding a second invitation mechanism.
- Profile switching, isolated credentials and data, explicit sharing roles.
- Tests across server routes, queries, jobs, exports, caches and AI context
  for cross-profile access.
- The user has not decided the sharing shape ("not sure yet", 2026-12-08):
  the plan must keep both a shared household and selective views possible.

## Decisions to bring to the user first

1. **Sharing shape.** Household profile (several members act for one profile)
   versus selective grants (one account or one report shared read-only), or
   both. The W6.1 model supports a household with no re-key; selective grants
   need a `profile_grants(profile_id, grantee_user_id, resource_type,
   resource_id, role)` table and a check in each repository.
2. **Roles.** Proposed: `owner` (everything, including members and
   connections), `editor` (map accounts, categorize, review; cannot see
   credentials or remove connections), `viewer` (read reports and balances).
   Is a viewer allowed to see transaction descriptions?
3. **Budgets in a household.** Explicit `files.profile_id` replaces the derived
   budget profile. Does a household budget need every member to have Actual
   file access (`user_access`), or does membership imply it?
4. **Leaving and removal.** When a member leaves a household, which
   connections stay? Proposed: a connection belongs to the profile, and the
   person who linked it is recorded only for audit.
5. **Deployment isolation.** One server for one household (current), or a
   hosted multi-customer service? The latter needs per-tenant keys and an
   operator-access policy before W6.2 can claim isolation.
6. **Shared categorization corrections.** W6.1 keeps CLI feedback per person
   on one device. Should household members share corrections on a shared
   budget? If so, that is a server-side store scoped to the profile, not the
   local sidecar.

## Milestones

### 1. Explicit budget profile and household profiles

- Change: `files.profile_id` (backfilled from the derived value); profiles
  without `personal_user_id`; `requireProfileBudgetMiddleware` reads the column.
- Acceptance: a household budget's bank data opens for every member and no one
  else.
- Verification: two-household deny tests in `financial/router.test.ts`.

### 2. Invitations and membership management

- Change: extend the accounts work's `invites` table (migration
  `1796932800000`; hashed single-use tokens, 7-day default) with nullable
  `profile_id` and `role`.
  - A new person: `signUp` (`auth/service.ts`) adds the `profile_members` row
    right after `useInvite`, in the same transaction.
  - A person who already has an account: a second redeem path for a signed-in
    user, with the same conditional `UPDATE` and then the membership insert.
  - Profile owners, not only the server admin, create invites for their
    profile. The `INVITER_STILL_OWNER` clause (`auth/repository.ts`) gains a
    profile case: while `profile_id` is set, the invite counts only while its
    creator is still an enabled owner member of that profile.
  - Owner-only member removal; revoking one profile's unused invites.
- Acceptance: an invitation works once, expires, and cannot be used by another
  signed-in person; removing a member ends their access at once; an invite dies
  when its creator stops owning the profile.
- Verification: route tests with three users (owner, invitee, stranger).

### 3. Roles in every check

- Change: `requireProfileMiddleware` takes the minimum role per route; Plaid
  credentials and connection removal require `owner`.
- Acceptance: a viewer cannot map, acknowledge, link or remove; an editor
  cannot remove a connection.
- Verification: a role × route table test.

### 4. Profile switching in the app

- Change: loot-core sends `X-Actual-Profile-Id`; a profile picker in Settings
  and the account menu (design per DESIGN.md, W7).
- Acceptance: switching changes the bank data shown and nothing leaks from
  local caches; signing out clears cached profile data.
- Verification: Playwright journey with two fixture users.

### 5. Selective sharing (only if the user chooses it)

- Change: `profile_grants`, read-only views of a granted account or report.
- Acceptance: a grant exposes only the named resource.

### 6. Cross-workstream permissions audit (gate G4)

- Change: none planned; an audit of every route, job, export, cache, CLI
  sidecar and AI context (W3 model inputs) against this contract, with deny
  tests for each gap found.

## Out of scope

- Authentication, password reset and sessions (accounts work).
- Multi-tenant hosting and operator isolation, until decision 5.

## Risks

- Actual's `user_access` sharing and profile membership could disagree.
  Mitigation: milestone 1 decides one source of truth for household budgets.
- Local caches in the app (loot-core, IndexedDB) can show a previous profile's
  data. Mitigation: milestone 4 clears them on switch and sign-out.

## Inputs from W6.1 (2026-12-08)

- Profiles, membership with `role = 'owner'`, per-budget links and the profile
  middleware are on `claude/w6-profile-ownership` (PROFILES.md, L010).
- Jobs are owned by `{ kind: 'profile', id }`, and the job framework checks
  `profiles.isActive` before every run. Member removal needs no job change.
- Actual's `user_access` sharing still opens a budget file without its bank
  data (`budget-not-in-profile`). Milestone 1 decides whether membership
  replaces it for household budgets.

## Progress

- [x] Sharing deferred by the user (2026-12-09); users stay separate
- [ ] Decisions agreed with the user
- [ ] Milestones 1–6

## Surprises
