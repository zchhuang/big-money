---
name: brain
description: Read and write the brain vault at brain/, the repo's durable memory of principles, codebase gotchas and lessons. Use before writing to brain/, when told "add to brain" or "remember this for next time", and when a task needs a principle or a past lesson. Not for per-task change logs (those go in docs/big-money/agent-ledger/) or product and architecture contracts (docs/big-money/).
---

# Brain

**The brain holds only what would change how a future agent works on a different task.** Low-quality or speculative notes degrade every session that reads them, so when in doubt, leave it out.

`brain/` is an Obsidian vault. A session-start hook prints `brain/index.md`, and another hook rebuilds that index when a file under `brain/` is added or removed.

## Where knowledge goes

| Kind                                         | Home                                             |
| -------------------------------------------- | ------------------------------------------------ |
| A durable lesson, gotcha, or principle       | `brain/` (this skill)                            |
| What one task changed and how it was checked | `docs/big-money/agent-ledger/`                   |
| Product scope, architecture, contracts       | `docs/big-money/` and package `AGENTS.md`        |
| A rule a tool can check                      | lint, type, test or hook: the `teach-rule` skill |
| How a skill should behave                    | that skill's `SKILL.md`                          |

## Structure

```
brain/
├── index.md        root, generated link list (don't hand-edit structure)
├── principles.md   grouped index of principles, with one line each
├── principles/     one engineering principle per note
└── <topic>/        create as needed: codebase/, workflow/, tools/ …
```

- One topic per file, lowercase and hyphenated: `brain/codebase/lage-cache-gotchas.md`.
- A new top-level folder gets an index-style note (links only) when it has more than a few notes.
- Link with `[[folder/file-name]]`.

## Writing

1. Read `brain/index.md`, then the notes near your topic. Edit an existing note before adding one.
2. Bullets over prose, `# Title` first, under about 50 lines. Principles keep their one-line `description:` front matter; other notes have none.
3. Cite paths and symbols, never line numbers, so notes don't go stale.
4. **The repository is public.** Never write real accounts, balances, payees, credentials, Plaid ids or anything from the owner's real server. Use demo data.
5. When you add a principle, add its line to `brain/principles.md` in the right group.

## Durability test

"Would I put this in the prompt for a different task?" Yes: brain. Only this task: the ledger entry or the PR. It's about a skill: edit the skill. It needs follow-up work: tell the user, or add it to `todos.md` when the noodle backlog exists.

## Maintenance

Delete notes that are outdated or subsumed, and merge overlapping ones. The `meditate` skill does a full audit.
