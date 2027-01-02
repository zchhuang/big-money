# 2027-01-01 — Make Big Money easier to try and contribute to (codex/open-source-launch)

Based on `562931302`. This work covers public onboarding and developer tooling.

- [The demo](../../../bin/demo.mts) uses the existing browser fixtures and a
  loopback sync process. It builds the fixture client separately and gives the
  server a temporary data root and an explicit environment. This keeps the
  visitor's regular profile, data and provider settings out of the demo.
  The development test server still keeps files between runs.
- [Docker setup](../DOCKER.md) uses a committed snapshot, a non-root runtime
  and an optional English-only build. Existing volumes may need permission
  changes. No application storage or financial contract changed.
- The README, contribution guide, issue forms and private reporting policy
  direct visitors to this fork. [The worked example](../engineering-workflow.md)
  connects #247 to a standalone review exercise and the procedure from #250.

## Verification

A fresh checkout ran `node bin/demo.mts --smoke` through signup, Test Budget
and the HTMX holding. Seven launcher tests passed, covering an occupied port, browser
failure, interrupted preparation and startup, and an unexpected server exit. Both Budget Check regression tests passed.
The exercise passed two proposed examples, failed the intended cross-month
case and passed all six checks with a corrected scratch copy.

The Docker quick start returned UP and served Big Money as UID 1001 on an
isolated local port. Lint, type checks, Knip, agent-file checks, PR hook tests
and local documentation links passed. Both Docker build modes served the app. A disposable named volume
kept its test file across container replacement. No live bank, production
data, existing volume migration or deployment was tested.

## Independent review of `a9417f540`

- Moved both launch scripts into the TypeScript check and verified them
  with strict mode. Enabled Chromium sandboxing. The file switcher is
  hidden on small screens, so the launcher now uses a desktop layout
  during setup and restores the window size before handing over control.
  A 960-pixel interactive run reached Wealth and removed its temporary
  directory after the window closed.
- Reproduced false success on cancellation and server failure. The new
  regression cases failed on the original launcher and passed after the
  changes. Interrupting the CLI during a disposable install stopped before
  the next command and returned exit status 1.
- The issue links need GitHub Issues enabled when the new forms reach the
  default branch. Private vulnerability reporting is already enabled.

## Independent review of `1c08419ad`

The fresh reviewer found no blockers. The CLI review identified three
environment and readiness cases. The launcher now checks the investment
fixture response in both modes, builds the worker for the local site root,
and resolves the temporary path before switching working directories.
An intercepted HTTP 503 on the fixture stopped an interactive run with
exit status 1 before it printed “Demo ready”. The relative-path regression
failed before the fix. All five launcher tests and a full smoke run with
`TMPDIR=.` and `PUBLIC_URL=/app/` passed afterward.

## Independent review of `a9af43ff7`

The fresh reviewer reproduced both a failed HTTP request and a successful
HTTP response containing an application error. Both stopped the launcher.
The CLI review found two build interactions.

- The nested browser build replaces the worker used by a development
  server. The launcher now installs and builds in a temporary local clone
  of the current commit. A smoke run with no global Yarn, a relative temp
  directory and a custom public URL preserved sentinel development worker
  and sync-server files and left no installation in the original checkout.
  This costs a fresh install and a few GB of temporary disk per run.
- Two existing Dockerfiles consume prebuilt assets. A disposable Docker
  context check failed before restoring those inputs and passed afterward
  with both builds present and local environment and lock files excluded.
  The documented quick start still built and served the app as UID 1001.

## Independent review of `fe02b6b02`

The fresh review found no actionable issues. The CLI review found that
terminal hangups could leave a temporary checkout behind and a relative
Playwright browser cache could resolve differently for install and launch.
A hangup regression failed before the fix. All seven launcher tests passed
afterward. Sending SIGHUP during a real install returned 1 and cleanup
removed the checkout. A new Chromium download into a relative cache
followed by the full smoke run passed.

## Independent review of `184085ea4`

The fresh reviewer reported no actionable defects. The CLI review identified
a relative temporary path that existed only in the calling checkout. A real
install with `TMPDIR=./.local-data` failed while linking dependencies in
the disposable checkout. Passing absolute temporary paths to build tools
fixed the install. The child-process regression and full browser smoke test
passed, and the demo checkout was removed.

## Independent review of `f1d8c4b9f`

The fresh reviewer found no blockers. The CLI review identified long
Windows paths and Linux sandbox policy as portability risks. The temporary
clone now enables Git long paths locally. The optional `--chrome` flag
uses installed Chrome with sandboxing and a separate profile. On macOS
the temporary clone reported `core.longpaths=true` and the Chrome smoke
test reached the expected holding with no Chromium download. Native
Windows checkout and restricted Linux desktop policies remain unverified.
