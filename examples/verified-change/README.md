# Would you merge this budget fix?

It is January 1. December had a budget, but January has none. A proposed
change claims to show spending suggestions only when the selected month has
a positive budget. Decide whether the change is safe to merge.

This is a standalone exercise based on [Big Money #247](https://github.com/zchhuang/big-money/pull/247).
The app contains the actual fix. This folder contains a deliberately flawed
proposal and invented amounts in cents.

## Review the proposal

Copy this folder to a scratch directory and open a terminal there. Use
Node.js 22.18 or later. You don't need a package install, an account or an AI key.

1. Run `node verify.mts --examples`. Both examples from the proposal pass.
2. Before opening the verifier, predict what happens when a different month
   has money assigned. Run `node verify.mts`. It exits with status 1 and
   names the counterexample. Reject the proposal and record that output.
3. Give a developer or coding agent the brief below. Keep the verifier in
   your own copy. After reviewing the diff, copy back only `candidate.mts`.
4. Run `node verify.mts` again. All six cases should pass, including the
   funded month. A change that hides every suggestion fails this check.
   Try moving the positive amount to another month and predict the result.

## Implementation brief

> Edit only `candidate.mts`. The input contains at most one entry per month.
> Return true only when the selected month's budget is positive. Treat a
> missing month as unfunded. Preserve the function signature. Show the
> smallest failing input you found and explain why the change fixes it.
> Stop for human review before committing.

## Reuse this workflow

Keep a copy of the [handoff](handoff.md) in your own project. Start with a
claim about observable behavior. Test a case the proposed fix might overlook
and a case where the old behavior must still work. Give the reviewer the exact
revision and a command they can rerun. Keep the decision to merge separate
from the work of writing the fix.

For the real application test and before-and-after screenshots, follow
[the engineering walkthrough](../../docs/big-money/engineering-workflow.md).
