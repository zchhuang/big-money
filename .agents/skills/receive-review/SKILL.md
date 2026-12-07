---
name: receive-review
description: Evaluate review feedback on its merits before acting on it. Use when processing review comments from a person, a review bot or another agent, or when asked to "address the comments", "respond to the review" or "fix the review findings".
---

# Receive review

**Rule: a review comment is a claim to check, not an order.** Reviewers, human and automated, are sometimes wrong. Agreeing with a wrong comment produces a wrong change.

## Collect everything first

On GitHub, feedback lives in three places: inline comments on the diff, top-level conversation comments, and review summaries. Fetch all three, with `--paginate` (the default page holds 30 items):

```bash
gh api repos/<owner>/<repo>/pulls/<n>/comments --paginate
gh api repos/<owner>/<repo>/issues/<n>/comments --paginate
gh api repos/<owner>/<repo>/pulls/<n>/reviews --paginate
```

Findings from a local reviewer (a subagent's report) are handled the same way, without the fetching.

## For each comment

1. **Check the claim.** Open the cited code and the code around it. Does the problem exist? If not, say so, with the evidence.
2. **Check the suggested fix against the project's rules.** A suggestion that breaks a rule in `AGENTS.md` or a guideline is declined, with a pointer to the rule.
3. **Check scope.** Is it about the code this change touches, or something the reviewer noticed in passing? Out-of-scope items become recorded follow-ups. They are not folded in.
4. **Check tests.** A behavior change comes with a test. A refactor leaves the existing tests passing.
5. **Decide:** accept, decline, ask, or out of scope. Write the decision down before editing anything.

## Where the answers go

Every comment gets an answer, including the ones you decline. Where you give it depends on what you were asked:

- **The user asked you to respond on the PR, or you are following the `shepherd-pr` skill:** post each answer as a reply in its thread.
- **Otherwise** (for example "fix the review findings"): make the code changes, and give the user a list of every comment with your decision and the reply you propose. Do not post. They post, or tell you to.

## What an answer says

What you verified and what you did. Leave out "you're absolutely right", "great catch", "good point": they report agreement, not evaluation.

A reply posted by an agent starts with 🤖, so readers can tell it was automated (this repository's rule; see `.github/agents/pr-and-commit-rules.md`):

> 🤖 Verified: the empty-input path does throw. Added a guard and `test_parse__empty_input`. Fixed in 3a4b5c1.

> 🤖 Checked the seven call sites. All pass a non-null value and the type enforces it. Leaving it as is; can add a runtime guard if you prefer.

> 🤖 Out of scope here. Recorded as a follow-up. Keeping this change to the migration.

## Mechanics

- While a review is open, push fixes as new commits. Do not amend or force-push away what the reviewer already read.
- If two reviewers disagree, state the conflict, say which you followed and why. Do not pick silently.
- A person's thread is theirs to resolve. When working unattended, do not change code for, reply to, or resolve a human reviewer's thread without direction from the user. Bot and agent threads you may handle.

## Warning signs

- You accepted a suggestion without opening the code around it.
- You are adding a check for a case the types rule out.
- The diff grew by a third from review changes alone. You are over-accepting.
- You declined something because fixing it is work. That is not a reason.
