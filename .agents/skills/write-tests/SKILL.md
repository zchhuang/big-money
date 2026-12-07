---
name: write-tests
description: Plan and write tests for a change or for named entry points - pick the lowest layer that proves each behavior, drive the real path, then have a fresh reviewer hunt for hollow tests. Use when a change lacks tests, when asked to "add tests for X" or "cover this endpoint", or after a bug got through. Typed only - "/write-tests".
disable-model-invocation: true
argument-hint: "<files, entry points, or 'diff'>"
---

# Write tests that can fail

Read `.agents/guidelines/testing.md` first. It defines what earns a test, what a real test looks like, and what makes one hollow. This skill is the procedure around it and does not repeat its rules.

## 1. Scope

The caller names the target: specific entry points, specific files, or the current diff. Do not pick targets by coverage number. If the target is vague ("improve coverage"), ask which behavior matters most.

## 2. Plan before writing

For each target, list the risks the change or the code carries, and choose the lowest layer that proves each one.

| Risk in the code                                             | Proof                                                                |
| ------------------------------------------------------------ | -------------------------------------------------------------------- |
| a decision: parsing, calculation, ordering, state transition | unit test of that logic                                              |
| a boundary: route, database, queue, file, another service    | integration test through the real entry point                        |
| an access rule                                               | a test that enters the deny branch as a caller who should be refused |
| a flag                                                       | both states: on, and off equal to today's behavior                   |
| a journey across several screens or services                 | one end-to-end test, only if its pieces already have tests           |

Write the plan as a short table: behavior, layer, the assertion that proves it. Add a line for **what is deliberately not covered and why**. An omission you can justify is fine; one you did not notice is not.

Check existing tests first. Extend a nearby test file and reuse its fixtures before creating new ones. If the project marks one test file as the pattern to follow, follow it; do not imitate the nearest file just because it is near.

## 3. Write

Write each test to the guideline. Two things belong to this procedure and not to the guideline:

- When a test needs heavy stubbing of your own services to run at all, do not write it. Record it as deferred, with what would make it testable.
- Keep to the plan. A test you think of while writing goes into the plan first.

## 4. Run and prove

- Run the new tests. Read the summary line: executed, passed, skipped.
- For each new test, state the code change that would make it fail. For the riskiest, make the change, watch it go red, and revert.
- A test that fails because it found a real bug stays. Fix the bug, or mark the test as a strict expected failure and report the bug. Never adjust the assertion to match wrong behavior.
- Three failed attempts at making a test pass: stop and ask.

## 5. Independent review of the tests

Start a subagent with no history from this session. Give it the test files, the code under test and this prompt:

```text
Review these tests. You are looking for tests that cannot fail or that test the wrong thing.
Read .agents/guidelines/testing.md first. For each test, answer:
1. What change to the code under test would make this fail? If none, say so.
2. Does it construct or call the real subject, or a stand-in?
3. Is anything patched that belongs to the system itself?
4. Are the assertions specific (values, rows, exclusions), or only shape and "was called"?
5. Is every deny branch entered by a caller who should be refused?
Report only tests with a problem: file, test name, the problem, the fix. Do not report style,
naming or missing tests for code outside the stated scope. "No problems" is a valid report.
```

Fix what it finds.

## 6. Report

- The runner's summary line.
- One line per new test: what it proves.
- Deferred items and gaps, each with its reason.
- Bugs found.

Do not report a count of tests added. A count rewards volume, and volume is how hollow tests get written.
