# 2027-01-01 — Bring Claude workflows to Codex (codex/claude-agent-port)

- Based on `origin/main` at `b67090f47`. Kept root and package guides,
  procedures, guidelines and agent briefs shared. Added Codex roles for
  `deep-agent` and `comment-sicko`, a Codex quick start in
  [.agents/harness.md](../../../.agents/harness.md) and the
  `$port-claude-to-codex` skill for future audits and ports.
- The sync command now mirrors explicit invocation in Codex metadata and
  preserves hand-written settings. CI checks both hosts. The checker skips
  other Claude worktrees. Codex hooks now use one file and adapt patches,
  brain indexing and GitHub connector payloads to the shared guards.
- Verified locally with Codex app-server discovery (62 repository skills,
  nine hooks, no project warnings), strict startup config, TOML and YAML
  parsing, skill validation, agent file check and sync, checker and hook tests,
  `yarn lint:fix` and `yarn typecheck`. The new tests reproduced missing
  patch handling, duplicate skill links and cross-worktree checks before fixes.
- Live hook execution awaits local trust via `/hooks`. Named role dispatch was
  unavailable in this chat. The harness guide covers manual fallbacks, provider
  limits and the separate Claude transcript and Noodle integrations. No app
  behavior or personal settings changed.
