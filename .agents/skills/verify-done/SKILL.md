---
name: verify-done
description: Gate every "done", "fixed" or "passing" claim behind evidence produced after the last change. Use before reporting that a code change is complete, before committing, and before opening or updating a PR. Triggers - "am I done", "ready to commit", "verify", "is it fixed". Skip when the turn only researched, explained or planned and no file changed.
---

# Verify before claiming done

**Rule: no completion claim without evidence produced after the last change.** A wrong "done" costs more than an honest "not yet".

## The gate

1. Name the claim you are about to make ("the empty-input crash is fixed", "the suite passes").
2. Pick the command that would prove it. Use the project's commands from `AGENTS.md` (Commands section). If none are listed, find them (package scripts, Makefile, CI config) and say which you used.
3. Run it now, in full. Earlier runs do not count: the tree has changed since.
4. Read the output, not only the exit code. Check it shows what the claim needs: the test count is not zero, the new test is in the list, nothing relevant was skipped.
5. Report the claim together with the command and the lines that prove it.

## What has to be proven

The project's definition of done is in `AGENTS.md`. Prove each item of it. If the project has none, use this minimum:

- Lint, format and type checks on the changed files: clean, not merely "ran".
- The tests for the changed module, named by file. Add the wider suite when the change touches shared code.
- Bug fix: the test that failed before the fix passes now. If you never saw it fail, say so.
- User-visible behavior: exercise it (run the command, call the endpoint, open the page) and capture what you saw.
- Migration or generated artifact: run it (up, down, up) or regenerate, and confirm the resulting diff is what you expect.

## Words that mean "I did not check"

"should work", "should pass", "probably", "seems to", "I think", "in theory", "as far as I can tell".

If one of these is about to appear in a completion message, run the check, or state plainly that the item is unverified and why.

## What does not count

- Re-reading your own diff.
- A run from before your last edit.
- "I did not touch that, so it cannot have broken."
- Another agent's report that it passed. Run it yourself.
- Making the failure disappear: a skip marker, a lint ignore, a loosened assertion, `--no-verify`.

## When you cannot verify

Say so. Give each claim one status:

- `verified`, with the command and the proving lines
- `unverified`, with the reason (no test exists, needs credentials, needs a device)
- `awaiting results`, with what it waits on (CI, a long job)

Never fold an unverified item into a general "done".

## Report shape

> Fixed the empty-list crash in `parse_rows`. `pytest tests/test_parse.py`: 14 passed, including the new `test_parse_rows__empty_input`. `ruff check src/parse.py`: clean. Unverified: files over 1 GB (no fixture).

Not this:

> All done! Everything should work now.
