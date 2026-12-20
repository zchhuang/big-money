---
name: execute
description: How a Noodle cook implements one backlog item or plan phase in Big Money - scope, worktree, verify against the Definition of Done, commit, open a ready PR, and yield. Use when Noodle schedules an execute stage, or when asked to "execute" a todos.md item or plan phase unattended. For interactive work, use deep-mode instead.
schedule: 'When backlog items in todos.md, or phases of a linked plan in plans/, are ready for implementation'
---

# Execute

Adapted from poteto/noodle (MIT). **The PR is the merge.** Noodle runs this repo in supervised mode; never merge a worktree into `main` yourself.

Operate autonomously. Never ask the user. Read `.agents/skills/deep-mode/worker.md` first: its stops and data rules apply. Track the work in your todo list, one item per change.

## 1. Scope

- **Plan phase:** read the phase and the overview in `plans/`, then the workstream in `docs/big-money/ROADMAP.md`.
- **Backlog item:** read the item in `todos.md`; read its linked plan if there is one.
- Read the latest `docs/big-money/agent-ledger/` entries and the `brain/` notes near the work.

Write down what changes and what doesn't. Too big for one PR, or needs a product call: yield with that finding instead of guessing.

## 2. Decompose

One function or type with its tests, or one bug fix, per change. Each change compiles on its own.

## 3. Implement in a worktree

**Never edit files on `main`.** Inside `.worktrees/` already: use it. Otherwise `noodle worktree create <descriptive-name>`. Use absolute paths or `noodle worktree exec <name> <cmd>`; never `cd` into a worktree. Delegate independent changes to subagents per `.agents/harness.md`.

Follow the playbook in `.agents/skills/deep-mode/playbooks/` that fits (feature, bug fix, refactoring), including its principles.

## 4. Verify

Run [`references/verification.md`](references/verification.md) after the last change. Never commit failing code.

## 5. Commit and open the PR

Follow the **committing-actual-changes** skill: `[AI]` commit messages, a ledger entry and a release note in the change, then push the branch and open a ready PR from the template, with each Testing claim's status. Do not run `noodle worktree merge`.

## 6. Yield

```bash
noodle event emit --session $NOODLE_SESSION_ID stage_yield --payload '{"message": "Opened <PR link>: <one-line summary>"}'
```

Without this the stage completes only on a clean exit, and interrupted work is lost.

## Scope discipline

Only what's in scope: no defensive code, compatibility shims or speculative features. Out-of-scope findings go in the yield message or as a `todos.md` item via `noodle adapter run backlog add`. A wrong plan is flagged, not silently changed.
