---
name: explain-diff
description: Write a teaching document about a diff, branch or PR - background, the core idea on a worked example, a code walkthrough, how it was verified, alternatives, and a self-test quiz. With "review" as the first argument it also tries to break the change - error paths, call-site audit, blast radius, verification gaps. Use to understand a change you did not write, including agent-written code, before you approve it. Typed only - "/explain-diff" or "/explain-diff review".
disable-model-invocation: true
argument-hint: '[review] [branch | PR number]'
---

# Explain a diff

The purpose is that the reader ends up able to review, defend and extend the change without opening the code. A short summary fails that purpose. The quiz is how the reader finds out whether they actually understood.

## Input

- A branch: `git diff <default>...<branch>` and `git log <default>..<branch>`. Read file contents with `git show <branch>:<path>`. Do not check the branch out.
- A PR: also read its title, body and checks (`gh pr view`, `gh pr checks`). The body is source material for the problem statement and the evidence.
- Nothing specified: the most recent set of changes made in this conversation.

## Output

One Markdown file, by default `notes/<YYYYMMDD>_<slug>/EXPLAIN.md` (`REVIEW.md` in review mode). Tell the user the path. Scale the document to the change: a small fix gets a short document with one diagram.

## Sections

1. **TLDR.** Three to five sentences: what the change does and why. Name the PR if there is one.
2. **Background.** The existing system as far as this change needs it. Read the nearest package `AGENTS.md` and the `docs/big-money/` docs it names, and cite the specific invariant or decision the change builds on. Include a diagram of the components involved, using the real module and function names.
3. **Intuition.** The essential idea, shown on toy data: a three-row example, with **every** case or branch the change introduces worked through to its outcome (a table of case, input, outcome works well). A before and after pair of the Background diagram is usually the most useful figure.
4. **Code.** A walkthrough grouped in a sensible order. For each group: what changed and what forced it to change. Quote the few lines that matter. Where a function branches (flag, mode, fallback), describe both sides. For a changed multi-step flow, add a sequence diagram with the changed steps marked.
5. **Verification.** What was run and what it showed; the exact command to re-run the tests; step-by-step manual checks covering each surface the change touches, including the off state of any flag and any error or rollback path. State what was not verified.
6. **Alternatives.** One or two genuinely different approaches, each with a two-column table of advantages and drawbacks. Omit the section if there are none.
7. **Quiz.** Five questions, see below.

### Review mode

When the first argument is `review`, insert these between Code and Verification:

- **Adversarial analysis.** Try to break it. Concrete findings only; leave out a heading with nothing under it.
  - Error paths: for each branch that can raise or return early, what state is left behind?
  - Missing cases: null, empty, duplicate, concurrent, out-of-order.
  - Silent changes: callers that were not modified but now behave differently.
- **State and integration audit.**
  - Every call site of each function whose signature or behavior changed, and whether it was updated.
  - The reachable states of any variables whose transitions changed; flag impossible or contradictory ones.
  - The invariants this code is supposed to keep, and whether it still does.
- **Blast radius.** Two or three sentences: the worst user-facing symptom if this is wrong, and whether that is data loss or security, or cosmetic.

In review mode, Verification also gets a **Gaps** subsection (key behavior with no test, especially anything from the adversarial analysis), and at least two quiz questions are about error paths or edge cases. Finish with a short verdict: safe to land, or what to fix first.

## Accuracy

- Measure every number before writing it: file and line counts from `git diff --stat`, commit counts from `git rev-list --count`, test counts from the diff or the run. A "five parts" claim followed by six subsections destroys trust in the rest.
- Cite real locations, `path/to/file.py:123`, read from the branch version of the file.
- Before stating the outcome of a worked example, re-read the code path, including its branches, and confirm the code produces that outcome. A wrong worked example is worse than none.
- Never write "no evidence available" without having looked at the PR and its checks.

## Writing

- Raise the problem before naming the mechanism that solves it.
- Concrete first, then the general statement.
- One idea per paragraph. State the logical link between paragraphs.
- Define a term once and keep using that exact term.
- Give both sides of a trade-off and say why one wins here.
- Plain declarative sentences. No rhetorical questions answered in the next line, no dramatic reveals, no closing punchlines, no strings of dashes.
- Diagrams as Mermaid or tables, never hand-aligned ASCII. Each diagram gets a sentence before it saying what to look at, and one after saying what to take from it.

## Quiz format

Five questions of medium difficulty: answerable only by someone who understood the change, but not trick questions. Spread them across background, idea, code and edge cases. Four options each, of similar length and specificity, with the correct letter varying. Each wrong option is a misconception someone could plausibly hold after skimming.

Every option gets its own toggle with a verdict and the reason:

```markdown
**1. <question>?**

<details>
<summary>A) <option></summary>

❌ <why this is wrong>

</details>

<details>
<summary>B) <option></summary>

✅ <why this is right>

</details>
```

Keep the blank lines inside each `<details>` block, or the Markdown inside will not render. Remind the reader to open the file in a Markdown preview so the toggles work.
