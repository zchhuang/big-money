---
name: strict-review
description: Demanding structural review of the current branch - abstraction quality, file growth, scattered special cases, logic in the wrong layer. Looks for the restructuring that deletes complexity, not for nits. Use before merging a large or agent-written change, or when a module is getting harder to work in. Typed only - "/strict-review".
disable-model-invocation: true
---

# Strict structural review

Correctness review asks "does it work". This review asks "is the codebase better or worse for it". Working code that leaves the design messier does not pass.

**Stance:** assume a simpler shape exists. Look for the restructuring that makes branches, helpers, modes or whole layers disappear, while behavior stays the same. Do not settle for a tidier version of a messy idea.

## Scope and method

Review the branch diff (`git diff --merge-base origin/main`, substituting your default branch), reading enough surrounding code to judge structure. Run it in a fresh context (a subagent or a new session) so the reviewer does not inherit the author's reasoning. Report findings; change nothing unless asked.

## Questions for every meaningful change

- Could this be reframed so that fewer concepts, branches or helper layers are needed?
- Did the diff add branching where a model, a type or a dispatcher should exist?
- Is this logic in the file and layer that owns the concept? Did feature-specific logic leak into a shared path?
- Is each new abstraction earning its keep, or is it a wrapper that only forwards?
- Did the diff add casts, optional parameters, `any`-like types or loosely shaped objects that hide the real contract?
- Is there now a second helper for something the codebase already has?
- Are independent steps serialized for no reason? Can related updates be left half-applied?
- Did a previously cohesive module become more coupled, more stateful or harder to scan?

## Presumptive blockers

Each of these needs a clear justification from the author to stand:

1. The change pushes a file from under 1,000 lines to over 1,000.
2. It adds special-case conditionals into an already busy or unrelated flow.
3. It solves a local problem by scattering feature checks across shared code.
4. It adds an abstraction, wrapper or cast-heavy contract that makes the design more indirect.
5. It duplicates an existing helper, or puts logic in the wrong layer when a clear home exists.
6. It keeps a lot of incidental complexity when a visible restructuring would delete it.

## Remedies to prefer, in this order

1. Delete a layer of indirection instead of polishing it.
2. Change the state model so conditionals disappear instead of being centralized.
3. Move the feature behind an existing abstraction so it becomes a natural extension.
4. Replace a condition chain with a typed model or an explicit dispatcher.
5. Separate orchestration from logic; extract a pure function.
6. Split the file by responsibility.

## Output

Findings in this order: structural regressions; missed simplifications; branching growth; boundary and type-contract problems; file size and decomposition; smaller modularity and legibility points.

For each finding: severity, location (`path:line`), what is wrong structurally, and the concrete restructuring you propose. A presumptive blocker that the author has not justified is `must-fix`; other structural problems are `should-fix`. A few high-conviction findings beat a long list. Leave out cosmetic notes when structural issues exist.

End with the verdict, in the same words `review-diff` uses: `no blocking issues` (with any follow-ups listed) or `must-fix items open` (naming the finding that blocks).

## Tone

Direct and specific. "This adds another special case to an already busy function; move it behind its own function with a name" is useful. "Consider maybe refactoring" is not.
