# Do not report

Findings a reviewer must drop. The review and security prompts read this file. Every entry here was, at some point, review noise: something that was reported, read, and not acted on.

Add an entry when you decline the same kind of finding for the second time. Remove an entry when it starts hiding real problems.

## Drop

- Formatting, naming and import order. The formatter and linter own those.
- Requests for more comments, more logging, more abstraction, or more defensive checks without a concrete failure.
- "Best practice" with no failure you can describe.
- Hypothetical scale, race or timing problems you cannot make concrete with an input and a sequence.
- Problems in code this change did not touch.
- Generated files, lockfiles, snapshots, vendored code.
- Dependency versions. A separate tool owns those.
- Test style, as long as the test drives real behavior and can fail.
- Anything the author already declined with a stated reason, unless new evidence exists.

## Never drop

Report these even when you cannot fully confirm them. Point at the line, say what you suspect, and mark the finding `uncertain`:

- A caller reaching data or an action that is not theirs.
- Secrets or user content written to logs, URLs or third parties.
- Data loss: a destructive migration, an overwrite without a guard, a delete without a scope.
- Injection where you can name the untrusted input and its path to the sink.
- A test changed so that a real defect now passes.
