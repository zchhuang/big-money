# 2026-12-12 — One file per agent-ledger entry (`claude/ledger-per-entry`)

- **Scope/branch:** project guidance, `claude/ledger-per-entry`, from main
  cbad7e048 (#83). Docs and agent instructions only.
- **Why:** six or more parallel agent sessions each appended to the end of
  `AGENT_LEDGER.md`, so every merge to main conflicted with every open PR.
- **Changes:**
  - New `docs/big-money/agent-ledger/`: one file per entry, named
    `YYYY-MM-DD-<short-slug>.md`, with a suffix when a date and slug clash.
    Its README holds the entry format (copied from the old "How to Maintain"
    section), the naming rule, how to list recent entries, and the rule that a
    later task never edits another task's entry.
  - `AGENT_LEDGER.md` is now the frozen archive: a header points to
    `agent-ledger/`, and its "How to Maintain" section, which told agents to
    append, now points to the README. No entry was rewritten or moved, so open
    PRs that appended to it still merge.
  - AGENTS.md: the "Where to Look" row and the "Agent Change Ledger" section
    point to the directory (199 lines). The alerts and PayPal plans now ask for
    an agent-ledger entry instead of an AGENT_LEDGER one.
  - Release note `agent-ledger-per-entry.md` (Maintenance), since the release
    note check covers everything outside `packages/docs/`.
- **Decisions:** no hook or script checks the ledger (`scripts/agent-hooks/`,
  `scripts/agent_files.py`, `.agents/`, `.github/agents/`, package guides and
  `CODE_REVIEW_GUIDELINES.md` have no reference), so none needed changing. The
  task that wrote an entry may still update it on its own branch before merge
  (review fixes), since nobody else touches that file.
- **Checks:** see the PR's Testing section (`yarn lint:fix`, `yarn typecheck`,
  `python3 scripts/agent_files.py check`, a repo grep for append instructions).
- **Remaining:** entries appended to the archive by PRs opened before this one
  stay there; new work uses the directory.
