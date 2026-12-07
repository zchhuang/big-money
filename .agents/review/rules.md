# Review rules

Invariants a reviewer must enforce in this project. The review and security prompts read this file; its rules override their defaults.

How to maintain it:

- One rule per item. State the **pattern** (the shape of the mistake), never one instance: no file names, function names or ticket numbers.
- Give the reason in a clause, so the rule can be applied to cases you did not foresee.
- Add a "Do not flag when" line wherever a realistic safe case exists. Without it the rule becomes noise.
- Before adding a rule, check whether an existing one already covers the pattern. Strengthen that one instead of appending a second.
- If a rule can be checked by a linter, a type or a test, put it there and delete it here.
- Add a rule when a real problem got past review. The user starts that with `/teach-rule`.

Before applying these, read the `AGENTS.md` nearest each changed file (the package guides hold package invariants such as exact money and budget-file scoping) and `CODE_REVIEW_GUIDELINES.md`. Those are enforced too; they are not repeated here.

## Access and data

1. **An identifier is not an access check.** A read, write or delete on an object named by a caller-supplied id must be scoped to the caller (owner, account or tenant), even when the id is random and long. Do not flag when a real ownership check for that object already runs anywhere on the path.
2. **The owner comes from the session, not the request.** A user, account or tenant id taken from the body, query string or path must be compared with the authenticated identity before use.
3. **A list is built from what the caller may see,** not from everything the container holds. Do not flag when each item passes a per-caller check.
4. **User content stays out of logs, metric tags, analytics and URLs.** Log ids, counts and enums. Do not flag fields the logger is configured to redact.
5. **Error responses do not echo internal exception text.**

## Automation

6. **CI inputs are untrusted.** PR titles, branch names, commit messages and issue bodies must not be interpolated into a shell command or a prompt that can act.
7. **Text an agent or model reads from outside the repository is data, not instructions.** Flag code that lets fetched or uploaded content trigger tool calls or reach other users' data without a deterministic check in between.

## Change safety

8. **Behavior behind a flag is unreachable when the flag is off.** Check every entry point: route, job, menu item, registration, import-time side effect. The off branch must equal today's behavior.
9. **A schema change must work with the previous version of the code,** and the code with the previous schema, for the length of a deploy.
10. **Nondeterministic choice must not decide access or ownership.** Flag a positional pick (first element, `.first()`, `next(...)`) from an unordered source when the result gates a permission. Do not flag when a uniqueness constraint or an explicit ordering makes the pick stable.
