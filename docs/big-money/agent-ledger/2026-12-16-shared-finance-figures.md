# 2026-12-16 — Net worth and budget figures move to loot-core (shared-finance-figures)

- **Task:** let an assistant give the figures the app shows. Second part of
  asking Claude about finances, on `claude/shared-finance-figures`.
- **Changes:** the calculations and the choice of ledger rows move from
  `components/wealth/` and `components/budget/overTime/` to
  `loot-core/src/shared/`, with their tests. No figure changes.
- **Decisions:** L052.
- **Checks:** in the PR.
- **Remaining:** the read functions, command line and MCP server that use them.
  Holdings rows are still worked out in `components/portfolio/`.
