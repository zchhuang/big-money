# Brief for a delegated task

<!--
For work handed to another agent: a subagent, a second session, a cloud agent.
The other agent sees this text and the repository. It does not see your conversation.

Before sending:
- Read the brief as if you knew nothing else. Could you do the task?
- Check the exact text for secrets, credentials, personal data and anything pasted from logs.
  Never forward a conversation instead of writing a brief: conversations carry all of those.
- Deciding that delegation is worthwhile does not authorize it. If it costs money, leaves the
  machine, or can be seen by others, the user approves first.
-->

## Goal

<One or two sentences: the outcome, and why it matters.>

## Context you need

- <Facts already established, so they are not rediscovered: what was tried, what was ruled out.>
- Read: `<path>`, `<path>`

## In scope

- <What to change or find.>

## Out of scope

- Do not merge, push to the default branch, or open anything other people will see unless stated above.
- Do not change files outside: `<paths>`.
- Do not change check configuration, CI workflows or dependencies.
- <Anything else specific to this task.>

## Constraints

- Commands: lint `<command>`, tests `<command>`.
- <Conventions that matter for this task.>

## Done when

- <An observable condition.>
- <The command that proves it, and what it must show.>

## Report back

- What you changed or found, with paths.
- The commands you ran and the lines that prove the result.
- What you did not verify, and why.
- Anything you noticed that is outside the scope.

<!--
When it comes back: its report is a claim. Fetch the commit it names, read the diff, and re-run
the verification yourself before telling anyone it is done. One writer at a time per set of files.
-->
