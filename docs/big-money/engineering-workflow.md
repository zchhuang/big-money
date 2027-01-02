# How Big Money uses coding agents

An agent can write a plausible fix for the wrong problem. Big Money records
the decision that the code must implement, the test that would catch a
regression, and the evidence a reviewer can check.

## Follow one change through the repository

On the first day of a month, a person can have a spending history and no
budget yet. Budget Check treated every empty category as a deliberate budget
of zero. It said some categories were fine and offered to change others.
Accepting those suggestions could leave the rest of the month unplanned.

[Pull request #247](https://github.com/zchhuang/big-money/pull/247) changed
what the page does when the month has no budget. You can check the reasoning
without installing an AI tool.

1. Read [the change record](agent-ledger/2026-12-29-budget-check-no-budget.md).
   It explains how a test run with the clock set to January 1 exposed the
   problem. The fix uses the same definition of a budget as the other views.
2. Compare [the old page](../pr-evidence/budget-check-no-budget/before-budget-check-1280.jpg)
   with [the fixed page](../pr-evidence/budget-check-no-budget/after-budget-check-1280.jpg).
   The page now offers to set up the month when the budget total is zero.
3. Inspect [the decision in CheckContent](../../packages/desktop-client/src/components/budget/check/CheckContent.tsx).
   The page checks the selected month's budget total before it asks for
   suggestions. The underlying spending calculation stayed the same.
4. Read [the regression test](../../packages/desktop-client/src/components/budget/check/BudgetCheckPage.test.tsx).
   It checks the funded month too. An implementation that always hides
   suggestions would fail that case.

After [installing dependencies](../../CONTRIBUTING.md#run-the-app-for-development),
run the test from the repository root.

```sh
node .yarn/releases/yarn-4.17.1.cjs workspace @actual-app/web test BudgetCheckPage.test.tsx
```

The test uses invented monthly totals and a simulated backend. It checks that
choosing **Copy last month** sends the correct month to the backend. It does
not test whether a server saves the copied budget.

## Try a smaller version

In the [standalone budget exercise](../../examples/verified-change/README.md),
you get a proposed fix that looks plausible. Use an independent check to
decide whether to accept it. The exercise needs Node.js 22.18 or later and
has no package dependencies.

## How the pieces fit together

- [Project instructions](../../AGENTS.md) identify the package guides, data
  boundaries, and checks that apply to a task.
- [Deep mode](../../.agents/skills/deep-mode/SKILL.md) adapts Lauren Tan's
  [pstack](../../.agents/THIRD_PARTY_NOTICES.md) playbooks. A developer can
  request a workflow for a bug, feature, or review. The [setup guide](../../.agents/harness.md)
  explains how to use the workflows in Codex, Claude Code, and Cursor. Review
  hooks before trusting them on your machine.
- [Agent checks](../../.github/workflows/agent-files.yml) validate instructions
  and generated files. [Application checks](../../.github/workflows/check.yml)
  test the software. Each catches a different kind of mistake.
- For an [authorized agent merge](../../.github/agents/pr-and-commit-rules.md#reviewed-merge),
  a fresh reviewer challenges the pull request at its current commit. The lead
  checks each finding, fixes confirmed defects, and requests another review
  after each change. Only the lead publishes and verifies the result on `main`.

[Pull request #250](https://github.com/zchhuang/big-money/pull/250) added this
merge procedure. Its [review record](agent-ledger/2027-01-01-reviewed-merge.md)
shows which findings led to new tests and which claims failed to reproduce.
