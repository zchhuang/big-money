# Agent Change Ledger

Project memory for completed agent work and consequential decisions, one file
per entry. This records software and project changes; financial transactions
belong in the application. [ROADMAP.md](../ROADMAP.md) defines scope and
milestones; this ledger records what actually changed and how it was checked.

Entries before 2026-12-12 are in the frozen archive,
[AGENT_LEDGER.md](../AGENT_LEDGER.md). Read it for older history; never append
to it.

## Reading recent entries

Before starting a task, read the latest entries and those relevant to your
workstream:

```bash
ls -1 docs/big-money/agent-ledger | sort | tail
```

File names sort by date, so the last names are the newest entries. Use `grep`
across this directory and the archive to find a workstream's history.

## Adding an entry

Add one new file for each completed task, including review-only tasks that
produce findings or decisions. Include it in the task's commit.

**Name:** `YYYY-MM-DD-<short-slug>.md`. The date is the day the entry is
written. The slug is the branch or topic in kebab-case, without the
`claude/` or `codex/` prefix (for example `2026-12-12-ledger-per-entry.md`).
If a file with that date and slug already exists, add a suffix: `-2`, `-3`, or
a word that tells them apart (`-review-fixes`).

**Never edit another task's entry.** An entry is only added, never rewritten,
moved, or deleted by a later task. Make corrections in a new entry that names
the one it corrects. The task that wrote an entry may still update it on its own
branch before it merges (for example to add review fixes).

## Entry format

Start the file with a level-1 heading: `# YYYY-MM-DD — <title> (<branch>)`.
Then record:

- Workstream/task and branch; known implementation/review commit references.
- Changes and the reason for consequential decisions.
- Checks actually performed and their results, including skipped/blocked checks.
- Remaining work, limitations, blockers, and useful handoff paths.

Keep entries concise and factual. Distinguish plans from completed work. The
commit containing an entry is available through
`git log -- docs/big-money/agent-ledger/<file>`; there is no need to amend an
entry to insert its own commit hash after publishing. Keep credentials, personal
financial data, email contents, and private session information out of entries.
Link implementation and docs rather than duplicating them.
