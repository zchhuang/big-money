# 2026-12-20 — Set up Noodle orchestration (ai/pstack-noodle)

- **Task:** fourth PR of the pstack port stack, on top of
  `ai/pstack-understand-write-fanout`. Agent files and config only.
- **Added:** `.noodle.toml` (supervised, Claude, skills from `.agents/skills`),
  the backlog adapters in `scripts/noodle/` (from poteto/noodle, with plan
  links read as `[[plans/<slug>]]`), a seeded `todos.md`, `.noodle/` ignored,
  and skills `noodle` (upstream reference, unchanged), `schedule`, `execute`,
  `quality`, `oops` and `todo`. `reflect`, `meditate` and `interrogate` gained
  `schedule:` hints so Noodle can run them as stages.
- **Decisions:** an execute stage ends by opening a ready PR and never runs
  `noodle worktree merge`, so the GitHub PR stays the merge gate. Execute
  verifies against the Definition of Done through
  `execute/references/verification.md`. Noodle's agent-team reference was not
  ported, and its model table now uses current Claude models.
- **Checks:** `backlog-sync` was run on the seeded `todos.md` and on a sample
  with plan links, and printed the expected items.
- **Not done:** Noodle itself was not installed or started here
  (`brew install poteto/tap/noodle`, then `noodle start`). Supervised mode's
  local-merge approval should be declined in favor of the PR.
