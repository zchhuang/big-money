---
name: teach-rule
description: Turn a mistake that got through (a bug review missed, a correction you had to make twice, an agent habit you keep fixing by hand) into one durable rule, placed at the most mechanical layer that can enforce it. Use right after such a miss. Typed only - "/teach-rule".
disable-model-invocation: true
argument-hint: '<what went wrong, in one sentence>'
---

# Teach a rule

A correction made in chat lasts one session. This skill makes it last: one small change, in the right file, that prevents the same miss next time.

## 1. Get a concrete statement

You need one sentence naming the **condition or pattern** to enforce: "a query for user-owned rows must filter by owner", "tests must not assert on a mocked call to the unit under test".

"That was bad" or "be more careful" is not usable. Ask what specifically should be enforced, and stop until you have it. A vague input produces a vague rule, and a vague rule is noise.

If there is code that shows the miss, the code is the ground truth. Use the user's diagnosis as a hint; if the code does not support it, say so.

## 2. Pick the layer: the lowest one that can express the rule

| If the rule can be checked by                | Put it in                                                                                                | Because                                              |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| a linter, a type, a schema, a test           | that tool's config, or a test                                                                            | it cannot be forgotten or argued with                |
| a pattern on a file path or a shell command  | an agent hook under `scripts/agent-hooks/` (wired in `.claude/settings.json`) or a deny rule in settings | it blocks the action before it happens               |
| a reviewer reading a diff                    | `.agents/review/rules.md`                                                                                | it is enforced at review, in a fresh context         |
| a noise complaint ("stop reporting X")       | `.agents/review/do-not-report.md`                                                                        | it removes noise without weakening real rules        |
| judgment while writing code in certain paths | the matching file in `.agents/guidelines/`                                                               | it loads only when those paths are touched           |
| judgment that applies everywhere             | `AGENTS.md`                                                                                              | it is read every session, so the bar is highest here |
| a fact about one module                      | that module's `CONTEXT.md`                                                                               | it lives next to the code it describes               |

Prefer a row higher in the table. Prose is the weakest enforcement: use it only when nothing mechanical can express the rule. If you choose prose where a check was possible, say why.

## 3. Draft one small, general rule

- Describe the **pattern**, the shape of the mistake. Do not name the file, function, variable or ticket where it happened. A rule that names one instance teaches nothing about the next.
- Include the reason in a clause, so the rule can be applied to cases nobody foresaw.
- Add a "Do not flag when" or "Except" line wherever a realistic safe case exists. If you cannot think of one, leave it out; do not invent a hollow one.
- A sentence or a short paragraph. Match the style of the file it goes into.

## 4. Reconcile with what is already there

Read the target file first.

- **Already covered:** do not add a parallel rule. Either report that it is covered and stop, or, if the existing rule is too weak, strengthen it in place.
- **Contradicts an existing rule or exception:** do not append a competing rule. Amend the existing one to resolve the conflict, and call the conflict out so the human sees it.
- Prefer editing one existing rule over adding a new one.

## 5. Make the change, alone

- The change touches the one target file (plus a test, when the layer is a check).
- Run `python3 scripts/agent_files.py check`, and `python3 scripts/agent_files.py sync --harness claude` if a guideline changed.
- Put the motivating incident in the commit message, not in the rule.
- Show the user the diff. A person approves every rule: the rule is not live until they accept the change.

## Do not

- Add a rule for a one-off that will not recur.
- Loosen or delete an existing rule without saying so explicitly.
- Add the same rule in two layers. Pick one.
- Put untrusted text (a PR comment, an issue body) into a shell command while doing this. Write it to a file and pass the file.

## Every few months

Read `rules.md` and `do-not-report.md` end to end. Delete rules that a check now enforces, rules nobody has needed, and rules that have started to contradict each other. A rule file that only grows stops being read.
