---
name: review-diff
description: Independent review of the current branch against one canonical review prompt, run in a fresh context so the reviewer does not inherit the author's reasoning. Use before opening a PR or merging, and after any agent-written change. Typed only - "/review-diff".
disable-model-invocation: true
---

# Review the diff in a fresh context

**Rule: the session that wrote the code does not review it.** The reviewer gets the repository and the prompt, and nothing of the author's reasoning.

## Steps

1. Find the base commit: the PR's base branch if there is a PR, otherwise `git merge-base HEAD origin/main` (substitute your default branch).
2. Work out the full path of [the review prompt](references/review-prompt.md). It sits in this skill's own folder, wherever the skill is installed.
3. Start one subagent with exactly this prompt, with the two values filled in. Do not paraphrase it and do not add your own summary of the change:

   ```text
   Review the changes on this branch. Read <full path of review-prompt.md> and follow it exactly.
   Base commit: <base>. You are read-only: report findings, change nothing.
   ```

   In a harness without subagents, open a new session in the same checkout and paste the same prompt.

4. Return the reviewer's report unchanged. Do not summarize, soften or pre-filter it.
5. Handle the findings the way the `receive-review` skill describes: check each one against the code, then fix it or decline it with a reason.

## Why it is built this way

- **One prompt file.** A CI reviewer, if you add one, reads the same file. Two copies of a review prompt drift apart within weeks.
- **Project knowledge lives outside the prompt.** The prompt reads `.agents/review/rules.md` (invariants to enforce) and `.agents/review/do-not-report.md` (noise to suppress). You tune review by editing those two files, usually through `/teach-rule`.
- **Fresh context.** A reviewer that has not seen the implementation conversation does not know which shortcuts were taken, so it does not excuse them.
- **Unfiltered hand-back.** The author is the worst judge of which findings matter.

## Limits

This is a correctness and rules review. For a dedicated security read the user can run `/security-pass`; for structure, `/strict-review`.
