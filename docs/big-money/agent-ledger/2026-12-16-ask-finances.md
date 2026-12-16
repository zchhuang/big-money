# 2026-12-16 — Ask Claude about your finances (ask-tools)

- **Task:** answer questions about the owner's finances from Claude, read-only.
  Third part, on `claude/ask-tools`, after the read-only key and the shared
  figures.
- **Changes:** nine questions in `loot-core/src/shared/ask/`; `actual ask` and
  `actual mcp`; four more reads for a read-only key, one of them new
  (`/plaid/freshness`); three skills in `packages/cli/skills/`.
- **Decisions:** L051, extended. Totals by default; rows are the person's choice.
- **Found:** `api.internal` is always null in the built CLI (the package is
  CommonJS, read once at import), so `actual categorize` cannot tell who is
  signed in. Not fixed here.
- **Checks:** in the PR, with the fifteen questions of the audit.
- **Remaining:** the owner makes a key and connects it. Alerts are not read. No
  calculation of how much of an investment's change was put in.
