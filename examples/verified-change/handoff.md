# Change request

- What did the user do? What happened, and what should happen instead?
- Which files or operations are in scope? Which need permission?
- What existing behavior must remain unchanged?
- How can someone reproduce this with disposable data?

## Implementer

Reproduce the failure. Make the smallest change that fixes it. Record the
revision, commands, results and anything you could not check. Stop for review.

## Independent reviewer

Start from the proposed revision in a clean checkout. Pick a counterexample
and a case that must keep working. Check both before and after the change.
Report any failure with a reproducer. Keep test inputs and logs free of user data.

## Decision

- Reviewed revision and base
- Reproduction and regression results
- Remaining risks and how to undo the change
- Accept, revise or stop, with a reason

Repeat the review if the revision changes. Publishing requires separate authorization.
