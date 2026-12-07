---
name: test-first
description: Red-green-refactor for new behavior and reproducible bug fixes. Use when implementing a function, endpoint or component with testable behavior, when fixing a bug a test can reproduce, or when asked for "TDD" or "write the test first". Not for spikes, visual-only changes, generated code, one-off scripts, or schema migration files.
---

# Test first

**Rule: a test you have not seen fail proves nothing.** Write the failing test before the code that makes it pass. If the code already exists, write the test, then break the code path and watch the test go red before you trust it.

## The cycle

1. **Red.** One test for one behavior. Run it. It must fail, and for the reason you expect: an assertion about behavior, not an import error or a fixture mistake.
2. **Green.** The least code that passes. No handling for cases that have no test. No extras "while here".
3. **Refactor.** Clean up test and code while the suite is green. Re-run after every change.

One cycle per behavior. A feature is many cycles.

## Before writing the test

Settle the file and the name from the project's testing guideline (`.agents/guidelines/testing.md`). The guideline says where the test file goes and how the test is named. Deciding this first avoids moving tests around later.

## What a real test looks like

The rules are in `.agents/guidelines/testing.md`; read it before the first cycle. Two of them decide whether the Red step means anything:

- The test drives the real subject: a real instance, the real endpoint. A mocked subject goes green while the real one is broken.
- The test can fail. If you cannot describe a code change that would make it fail, it is not a test.

## When behavior crosses layers

One of the cycles is a flow test: start at the outermost entry point and check the observable side effects.

## During refactor

Extracting a helper does not by itself call for a new test: its behavior is still covered through the entry point. Give the helper a test of its own only when its logic is hard to reach from outside, as the testing guideline says. Such a test passes the moment you write it, which is correct here: the behavior already exists.

Do not add abstractions for requirements nobody has stated.

## Excuses

| Excuse                                                    | Answer                                                                            |
| --------------------------------------------------------- | --------------------------------------------------------------------------------- |
| "Too simple to test"                                      | Then the test takes a minute                                                      |
| "I will add tests once it works"                          | That is the habit this skill exists to stop                                       |
| "An existing test covers it"                              | Then no new code is needed. New code, new test                                    |
| "Construction needs too much setup, I will mock it"       | Hard setup is design feedback. A mocked subject cannot catch a broken constructor |
| "Mocking the database is faster"                          | Use the project's real test database when it has one                              |
| "I will put it in the file that already has the fixtures" | Share the fixture. Keep the test where the mirror rule says                       |
