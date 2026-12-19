# Guidelines

Declarative rules for particular parts of the codebase. One file per topic.

A guideline answers "when I touch these paths, what must be true?" It is not a procedure. Step-by-step work belongs in a skill under `.agents/skills/`. A fact about one package belongs in that package's `AGENTS.md`, and module detail in its contract doc under `docs/big-money/`.

## Format

```markdown
---
description: One line saying what the rules cover.
paths:
  - 'src/db/**'
  - '**/migrations/**'
applies_to: When adding or changing a query, a model or a migration.
---

# Title

- When X, do Y, because Z.
```

- `paths`: globs for the files the rules govern. Use `always: true` instead only for rules that apply to every task; those are loaded every session, so there should be very few.
- `applies_to`: the trigger in plain words, for a reader deciding whether to open the file.
- `description`: one line, shown in listings.

## How they reach the agent

`python3 scripts/agent_files.py sync --harness claude` renders each guideline into `.claude/rules/<name>.md` with the same `paths`, so Claude Code loads it when a matching file is opened. The rendered files are generated: edit the guideline, then sync. `sync --check` fails when they have drifted; CI runs it.

A harness with no path-scoped rules reads `AGENTS.md`, which tells it to open every guideline whose `paths` match the files in play.

## Writing rules

- **One rule per bullet: when, what, why.** A rule without its reason gets applied wrongly at the edges, or dropped as arbitrary.
- **Show a bad and a good example** when wording alone is ambiguous. Keep each to a few lines.
- **Say what the rule does not cover** when people keep over-applying it.
- **If a tool can check it, make the tool check it,** and name the check here. A rule that claims enforcement it does not have is worse than an honest "by review only".
- **No procedures, no history, no ticket numbers.**
- **Under 300 lines.** If a guideline outgrows that, it is covering two topics.
- **Delete rules that stopped being true.** Wrong guidance is followed as faithfully as right guidance.

## Starting set

Only guidelines that match this repository are kept here. An unused guideline is noise that still costs attention.
