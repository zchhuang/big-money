---
name: setup-models
description: Pick which model each agent role uses (code, judgment and prose, swarm workers, review and design panels) and write a personal rule that the ported pstack skills read. Use when setting up a new machine, when a model is unavailable, or to change the cost and quality budget. Typed only - "/setup-models".
disable-model-invocation: true
---

# Set up models

**Write a personal rule, never a repo file.** Model choices are per person and per machine; `.agents/harness.md` holds the defaults every skill falls back to. Adapted from pstack's `setup-pstack` (MIT).

In Codex, use the models and effort choices exposed by the current client.
Map the roles below to those choices, flag any missing vendor and return a
session recommendation after step 3. Skip Claude and Cursor settings writes
and the persistent configuration test.

## 1. Detect

List the models this session can actually pass to a subagent: in Claude Code, the `model` values the `Agent` tool accepts, each with its `effort` values; in Cursor, the slugs the `Task` tool accepts. That list is the dependable source. Note any non-Anthropic model the harness offers, for the panel seat.

## 2. Ask for a budget

Ask once, with three options, and name the current budget if a rule exists:

- `small`: one step below the defaults; Sonnet for swarm workers.
- `large` (default): the table in `.agents/harness.md`.
- `max`: one step above, still never above `xhigh`.

## 3. Confirm the roles

Show every role from `.agents/harness.md` with the model and effort the budget gives it, marking any model not detected in step 1. Ask whether to accept or change specific roles.

## 4. Write

| Harness     | File                                                    |
| ----------- | ------------------------------------------------------- |
| Claude Code | `~/.claude/rules/models.md` (loaded into every session) |
| Cursor      | a user rule named `models`, always applied              |

Write a `# budget: <label>` line, then one line per role as `<role>: <model> <effort>`, for example `swarm workers: opus high`. Overwrite the whole file. Never put these lines in `AGENTS.md` or a repo file.

## 5. Check

Spawn one tiny subagent with the code role's model to confirm it is accepted. If it is rejected, fall back to the role's default and rewrite that line.

**Reply:** the role table as written, the file path, and any role that fell back.
