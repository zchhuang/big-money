# 2026-12-16 — A read-only key for assistants (ask-finances)

- **Task:** the owner wants to ask Claude about their finances. First of three
  parts, on `claude/ask-finances`: the key, then shared read functions with an
  MCP server, then skills.
- **Changes:** `sync-server/src/read-keys/` with migration `1798400000000`;
  `validateSession` accepts a key for listed routes only; a read-only mode in
  loot-core; `--read-key` in the CLI; Settings, Assistant access.
- **Decisions:** L051. Contract: [ASSISTANT_ACCESS.md](../ASSISTANT_ACCESS.md).
- **Found:** reading with a login is not read-only. With a payment due, the
  CLI's `accounts list` posted it and pushed 8 to 11 changes; with a read key,
  none.
- **Checks:** in the PR.
- **Not verified:** an end-to-end encrypted budget, a real budget.
- **Remaining:** net worth, budget over time and holdings are worked out in the
  app's screens only. They move to loot-core before an assistant can give the
  app's figures.
