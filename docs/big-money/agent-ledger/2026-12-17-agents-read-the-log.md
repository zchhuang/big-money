# 2026-12-17 — Agents are told to read the log first (claude/agent-guidance-logs)

- **Task:** the owner asked that agent guidance point to the new server log.
- **Changes:** a "For agents" section in [LOGS.md](../LOGS.md); pointers from
  `AGENTS.md` and the `debug` and `troubleshooting-actual-dev` skills.
- **Decisions:** agents may read the real server's log file. Nothing else in
  `~/BigMoney` is opened up, and real lines stay out of this public repository.
- **Checks:** in the PR. Documentation only.
- **Remaining:** milestones 2 to 4 of `plans/w8-4-diagnostics.md`.
