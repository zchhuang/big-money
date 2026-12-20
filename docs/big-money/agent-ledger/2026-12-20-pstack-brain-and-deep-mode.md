# 2026-12-20 — Port pstack conventions: brain vault and deep mode (ai/pstack-brain-and-deep-mode)

- **Task:** bring Lauren Tan's agent conventions into Big Money, as the owner
  asked after reviewing her work. First of a stack of four PRs (this one,
  verification and review skills, understanding and writing skills, noodle).
  Agent files only; no app code changes.
- **Added:**
  - `brain/`, an Obsidian vault (from poteto/brainmaxxing) holding the 24
    pstack principles in `brain/principles/`, a grouped index in
    `brain/principles.md`, and a generated `brain/index.md`. Six principles
    gained a Big Money paragraph (never-block stops, prove-it-works on 5007,
    type-system-discipline naming loot-core's unbranded `Amount`, idempotent
    connector work, encode-lessons via teach-rule, fix-root-causes via debug).
  - Skills `brain`, `reflect`, `meditate`, `ruminate`, and `deep-mode`
    (adapted from poteto-mode) with its 22 playbooks, `worker.md` and
    `scripts/worktree-audit.sh`.
  - `.agents/harness.md` mapping subagents, model roles and transcript folders
    for Claude Code, Cursor and Codex; `.claude/agents/deep-agent.md`.
  - Hooks `inject-brain.sh` (SessionStart) and `auto-index-brain.sh`
    (PostToolUse, rebuilds the index when a brain file is added or removed),
    wired in `.claude/settings.json` only.
  - `.agents/THIRD_PARTY_NOTICES.md` with the MIT notice.
- **Decisions:** principles live in `brain/` rather than as 24 skills, so the
  skill list stays short and the vault is one place to read. The ledger keeps
  per-task records; the brain keeps lessons that outlive a task. Deep mode
  keeps the repo's stops (5006, issues, merges, undecided design) above
  pstack's looser autonomy, and its PR playbook follows the repo template and
  `[AI]` titles. `AGENTS.md` stays at 200 lines by tightening two sections.
- **Not done here:** the skills deep mode routes to (architect, swarm, arena,
  interrogate, unslop and others) arrive in the next PRs of the stack. The
  brain hooks are not wired for Codex or Cursor.
