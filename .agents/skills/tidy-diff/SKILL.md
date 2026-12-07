---
name: tidy-diff
description: Pass over the current diff for duplicated helpers, needless complexity and missed reuse, without changing behavior. Use after a change works and before committing or opening a PR. Typed only - "/tidy-diff".
disable-model-invocation: true
---

# Tidy the diff

**Rule: this pass removes code, not behavior.** A change that alters what the code does is a refactor. It needs its own tests and its own commit.

## Scope

Only what this branch changed, committed or not:

```bash
git status --short
git diff --merge-base origin/main --name-only
git diff --merge-base origin/main
```

Substitute your default branch for `origin/main`. `--merge-base` compares against the point where the branch left the default branch, and it includes uncommitted work. Brand-new files that are not yet tracked appear only in `git status`; read those directly.

Code outside the diff is out of scope, however tempting.

## Three passes per changed file

1. **Duplication.** For every new function, class, constant or pattern, search the codebase for one that already does the job. If it exists, delete the new one and use it.
2. **Complexity.** Look for:
   - nesting four or more levels deep (use early returns, or extract)
   - nested ternaries
   - parameter lists of six or more (group them into a typed object)
   - a loop that is really one bulk operation
   - hand-rolled retry, caching or pooling where the project has a helper
   - runtime checks for cases the types already exclude
   - unused imports, dead branches, unused variables
3. **Conventions.** Compare against `AGENTS.md` and every guideline whose scope matches. Fix deviations.

## Remove what a careful author of this file would not have written

Compare each change with the code around it. Remove:

- defensive checks and `try`/`except` blocks that are unusual for this part of the codebase and guard against nothing specific
- type escapes added to get past the checker (`any`, casts, ignore comments)
- names, structure or comment density that do not match the rest of the file

## Comments

Delete comments that restate the code. Delete comments that narrate the change: "fix for", "previously", "now does", a PR or ticket number used as history. The reader does not have the old version.

Keep comments that give a timeless reason: an invariant, a trade-off, a constraint from an external system. Keep forward-looking TODOs that point at a tracking issue.

## Leave alone

- Generated code. Regenerate it if it is wrong.
- Hot paths without a benchmark. Simpler can be slower.
- Tests. Clarity beats brevity in a test.
- Anything not in the diff.

## Prove nothing changed

Run the module's tests and lint. Then re-read the tidy diff: every removed line must be equivalent to nothing (a deleted comment, dead code, a duplicate replaced by the original).

## Stop signs

- You are about to delete a `try`/`except` or a guard because it "looks unnecessary". Find what it catches first.
- You are replacing clear code with a clever one-liner. Denser is not simpler.
- The tests pass, but none of them covers the line you changed.
- The tidy diff is larger than the original change. You are refactoring. Stop and split it out.

## Report

One line per simplification: what changed, why it is equivalent, which existing helper it now uses.
