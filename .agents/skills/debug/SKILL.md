---
name: debug
description: Root-cause debugging for bugs, failing or flaky tests, and behavior you cannot explain. Use when a fix attempt has already failed, when the cause is not evident from the error, or when asked to "debug", "investigate", "track down" or "why is this failing". Skip for errors whose message states the fix (typo, missing import, wrong argument).
---

# Debug by narrowing, not guessing

**Rule: after three failed fixes, stop fixing.** Three misses mean your model of the system is wrong somewhere. Change where you are looking, not which patch you try.

## Before you start

- Look for prior art: `git log --oneline --grep "<keyword>"`, `git log -S "<symbol>" -- <path>`, and the project's notes directory if it keeps one.
- For anything longer than a few minutes, keep a log file (for example `notes/<date>_<slug>/LOG.md`): the symptom, the expected behavior, every command and what it showed, each hypothesis and how it was ruled out. The log is what lets you, or the next session, resume without repeating work.

## Phase 1: locate

Find where the bug is before deciding what it is.

- Read the whole error again: exception type, message, line, full stack.
- For a problem in the running Big Money app, read the server's log first. `docs/big-money/LOGS.md` says where it is, what each line means, and what you may read.
- Reproduce it on demand. Then shrink the reproduction: one record, one request, one step.
- List what changed, widely: your diff, dependencies and lockfile, config and flags, environment, data shape, upstream services, caches. Use `git bisect` when a known-good commit exists.
- Narrate the data flow one step at a time. The step you cannot narrate is where to look.
- Print the value at each boundary (entry point, service, storage, external call) and find the first boundary where it is wrong.

**Gate:** write one sentence, "The bug is in X because Y." If you cannot, stay in Phase 1.

## Phase 2: compare

Find a working case: a sibling code path, a passing test on the same path, an older commit. List every difference between working and broken (inputs, call order, config, timing). The cause is usually in that list.

## Phase 3: test one hypothesis

- One hypothesis. "X or Y" is two.
- Run the smallest experiment that could disprove it.
- Change one variable.
- If it is disproved, log it and form the next one. A ruled-out hypothesis is a result.

## Phase 4: fix

- Write the test that reproduces the bug and watch it fail.
- Make the smallest fix. No clean-up riders; those are a separate change.
- Run that test, the module's tests, and lint. Read the output.
- Record the root cause and the fix in the log.

## Checks when stuck

- Is the code you are editing the code that is running? Right process, right file, reload happened, log line reached.
- Which component are you most sure is fine? Check that one.
- What would have to be true for this behavior to be correct?

## Excuses

| You are thinking                                   | Do this instead                                                                                                                  |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| "Quick fix, let me just try" (for the fourth time) | Go back to Phase 1                                                                                                               |
| "Probably flaky"                                   | Run it ten times, or reproduce with the exact inputs                                                                             |
| "The error message is useless"                     | Read all of it, slowly                                                                                                           |
| "Cannot reproduce locally"                         | Keep shrinking. If you still cannot after an honest attempt, stop and report what you tried. Do not ship a fix you cannot verify |
| "Unrelated to my change"                           | Your change is the newest difference. Rule it out first                                                                          |
| "I have fixed this kind of bug before"             | Then it is in the history or the notes. Find it                                                                                  |
