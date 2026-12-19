# 2026-12-19 — Apply the prompt audit's fixes (prompt-audit-fixes)

- **Task:** apply the 2026-12-19 prompt audit of the agent instruction files,
  approved by the owner, plus its flagged demo-server finding. Branch
  `claude/prompt-audit-fixes`. Instruction files only; no code changes.
- **Applied (audit findings 2–13):**
  - `review-actual-pr` is scoped to upstream actualbudget/actual PRs; a bare PR
    number now points to `/review-diff`. A citation of a missing `AGENTS.md`
    section is dropped.
  - `receive-review` no longer names the nonexistent `shepherd-pr` skill.
  - `running-vrts` describes the three captured themes as `fixtures.ts` does
    (stale `auto` rendered as Normal, Normal, Late), and states the no-CI
    snapshot fallback in the present tense.
  - The sync-server guide says "These modules" above its module table.
  - References to `CONTEXT.md` and `docs/README.md`, which do not exist, now
    point to package `AGENTS.md` files and `docs/big-money/` contract docs
    (teach-rule, guidelines README, design-first, review-diff prompt,
    explain-diff).
  - `committing-actual-changes` names this fork and lists only rules the rules
    file holds; its repeated "Read it." is removed.
  - The PR-title rule and `yarn typecheck` comment drop capitals; the security
    prompt drops "Reason step by step" and keeps its method.
- **Applied (finding 1, flagged in the audit, approved by the owner):** demo
  data and testing point at `yarn start:test-server` (localhost:5007) in
  `AGENTS.md`, `packages/desktop-client/AGENTS.md` and the
  `troubleshooting-actual-dev` skill, each saying that 5006 is the owner's real
  server. `yarn start:server-dev` left the root command list; it binds 5006, and
  its one use, Plaid sandbox work, stays documented in `PLAID.md`.
- **Not applied:** findings 14–17 were flags for the owner (design-first gate,
  import-order conflict, Playwright version in `running-vrts`, the impeccable
  exception to the symlink note) and were not part of the approval.
- **Checks:** each hunk was checked against the repository before applying
  (no `CONTEXT.md` or `docs/README.md` exists; no `shepherd-pr` skill; no hook
  checks PR titles; `fixtures.ts` theme order). The sync-server hunk's context
  had moved and was applied by hand. `python3 scripts/agent_files.py sync
  --harness claude` reported in sync; `check` reported ok after `AGENTS.md` was
  kept at 200 lines; `yarn lint:fix` exited 0. A Maintenance release note is
  added because the release-notes check counts `.agents/` as non-docs.
