---
name: design-first
description: Explore before building. Use before a change that adds a module, a dependency, a schema or a public interface, or where more than one reasonable approach exists. Searches for code to reuse, asks what the code cannot answer, proposes 2-3 approaches with trade-offs, and waits for a choice. Triggers - "how should we build", "design this", "brainstorm", "explore approaches". Skip for a fix with an obvious cause and its test, renames, version bumps, and requests that already specify the implementation.
---

# Design first

**Rule: no implementation until an approach has been presented and chosen.** "Too simple to need a design" is how changes of this kind go wrong.

## 1. Find what already exists

Before proposing anything:

- Search for functions, components and helpers that already do part of the job: by name, by concept, by the types involved.
- Read the `AGENTS.md` of each package you expect to touch and the `docs/big-money/` contract docs it points to. Read every guideline in `.agents/guidelines/` whose scope matches.
- Find one place in the codebase that solves a similar problem and note how it does it.

Report what you found, with paths. If something existing covers the need, the proposal is "use it".

## 2. Ask what the code cannot tell you

One to three questions, chosen because the answer changes the design: who calls this, expected scale, request path or background, what should happen on failure, whether breaking an existing pattern is acceptable. Do not ask what you can find by reading. Do not guess at what you cannot.

## 3. Propose two or three approaches

For each one:

- **Name** in one line
- **How it works** in three to five sentences
- **Buys**: what you get
- **Costs**: complexity, migration, blast radius, performance
- **Files that change**: rough list

They must be different approaches, not one plan and two strawmen.

## 4. Recommend one

Say which you would pick and why, in two or three sentences. If "what I would do by default" differs from "what your constraints point to", say both.

## 5. Stop

No code, no scaffolding, no implementation task list until the user picks or redirects.

After approval, for work with several steps write a short plan first: the steps, and for each step the check that proves it is done. Use `.agents/templates/plan.md` if the project has it, and save the plan as `plans/<slug>.md`. Small changes go straight to implementation.

## Signs this was skipped

- You are creating a helper without having searched for one.
- You are introducing a pattern where a similar one already exists.
- You resolved an ambiguity with "they probably meant".
- You presented a single option as the obvious one.
