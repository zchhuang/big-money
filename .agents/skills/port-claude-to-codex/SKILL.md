---
name: port-claude-to-codex
description: Port or audit Claude Code instructions, roles, skills, rules and hooks for Codex. Use when migrating a repository from Claude, bringing new Claude workflows into Codex, or checking whether the two setups still agree.
---

# Port Claude Code workflows to Codex

**Keep one source for shared guidance. Preserve the original workflow and report any behavior Codex cannot reproduce.**

1. Establish scope. Check the branch and working tree. Inventory tracked root and nested `CLAUDE.md`, `AGENTS.md`, `.claude/`, `.agents/` and `.codex/` with `git ls-files`. Follow repository imports and symlinks once. Separate generated output from authored files. Exclude personal settings, permissions, credentials, memory, transcripts, worktrees and installed third-party payloads. Never execute imported commands just to inventory them.
2. Compare each source with its destination. Record shared, missing, conflicting and host-specific behavior. Preserve existing Codex rules and user edits. Resolve conflicts from current project guidance or flag the unresolved choice. For an audit only, stop after read-only checks.
3. Translate missing behavior at the narrowest scope.
   - Put lasting rules in the corresponding `AGENTS.md`. Keep package scope. Point to imported reference files under the conditions that require them. Give path rules a visible trigger in the guide.
   - Keep procedures in `.agents/skills/<name>/SKILL.md`. Preserve resources and triggers. Translate explicit-only invocation to `policy.allow_implicit_invocation: false` in `agents/openai.yaml`. Use `$name` in Codex. Check YAML with a real loader.
   - Map each project role to `.codex/agents/<name>.toml` with `name`, `description` and `developer_instructions`. Reference the shared brief. Document how to pass it to a general delegate if named roles are unavailable. Verify the host offers any required model, isolation or tools.
   - Compare event, matcher, input shape, exit status and trust for each hook. Reuse shared scripts and test representative payloads in a temporary checkout. Keep hook approval with the user. Flag unsupported integrations and any manual fallback.
4. In Big Money read `.agents/harness.md`. Run `python3 scripts/agent_files.py sync --harness claude --harness codex --check`. Review drift, apply without `--check` for a requested port, then rerun the check. Run `python3 scripts/agent_files.py check`, `python3 scripts/test_agent_files.py` and the relevant hook tests. Elsewhere use that project's tooling.
5. Check discovery in a fresh Codex session or local app server. Compare loaded skills against the inventory and inspect hook warnings and trust separately. Exercise changed behavior with fixtures. Distinguish parsed definitions from live dispatch.

Report what was reused, what changed, how to invoke it, checks run, and any missing capability or approval. If everything already matches, say so and leave the files alone.
