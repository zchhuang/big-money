---
name: plan-review
description: Have a second, different model review an implementation plan before any code is written, and iterate until it approves or the round limit is reached. Use for plans that touch a data model, a public interface, security, or more than a handful of files. Typed only - "/plan-review".
disable-model-invocation: true
---

# Second-model plan review

A different model has different blind spots. It reads the plan and the repository, not this conversation, so it does not inherit the assumptions made here.

## Before starting

- A written plan exists.
- A second agent CLI is installed and signed in. Check with `command -v codex claude gemini`. Use one from a different vendor than the model writing the plan when you can.
- If none is available, say so and stop. Do not install, update or reconfigure the user's tools.

## 1. Write the brief to a file

Create a scratch directory outside the repository and write `round-1.md` containing:

1. **The user's requirements and constraints,** in their words where possible. The reviewer cannot see the conversation. A plan that drifted from what was asked looks fine without this section.
2. **The plan.**
3. **What to check:**
   - Does the plan meet the requirements?
   - Correctness: missed cases, wrong assumptions about the existing code.
   - Fit: does it reuse what exists, or reinvent it? Does it follow `AGENTS.md` and the nearest `CONTEXT.md`?
   - Risk: data, security, migration, rollback.
   - Is there a simpler way?
4. **The required last line:** exactly `VERDICT: APPROVED` or `VERDICT: REVISE`.

## 2. Run the reviewer read-only

Non-interactive, with no ability to write. For example:

```bash
codex exec --sandbox read-only -o round-1.review.md "Read <path>/round-1.md and follow it."
```

```bash
claude -p "Read <path>/round-1.md and follow it." --permission-mode plan > round-1.review.md
```

Flags change between versions. Confirm them with `--help` before relying on them.

## 3. Read the verdict

- Last line is `VERDICT: APPROVED`: go to step 5.
- Anything else, including a friendly reply with no verdict line: treat it as `REVISE`.

## 4. Revise

For every point the reviewer raised, decide: accept and change the plan, or decline with a reason. A suggestion that conflicts with the user's stated requirements is declined and reported. It is never applied silently.

Write `round-2.md`: the requirements again, the full revised plan, a "changed since last round" section, and the points declined with reasons. Resume the same reviewer session when the CLI supports it (`codex exec resume <id>`); otherwise start a new one and give it both files.

Keep every round's files. They are the record of how the plan changed.

## 5. Stop

Stop at `APPROVED` or after **three** rounds, whichever comes first. Reaching the limit is not approval: say which points are still open.

Show the user the final plan, what changed in each round, what was declined and why, and anything unresolved. The second model's approval is advice. The user approves the plan.
