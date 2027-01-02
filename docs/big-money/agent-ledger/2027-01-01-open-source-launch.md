# 2027-01-01 — Make Big Money easier to try and contribute to (codex/open-source-launch)

Based on `562931302`. This work covers public onboarding and developer tooling.

- [The demo](../../../bin/demo.mjs) uses the existing browser fixtures and a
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

A fresh checkout ran `node bin/demo.mjs --smoke` through signup, Test Budget
and the HTMX holding. Two launcher tests passed, including an occupied port
and cleanup after a browser error. Both Budget Check regression tests passed.
The exercise passed two proposed examples, failed the intended cross-month
case and passed all six checks with a corrected scratch copy.

The Docker quick start returned UP and served Big Money as UID 1001 on an
isolated local port. Lint, type checks, Knip, agent-file checks, PR hook tests
and local documentation links passed. The browser run was headless. No live
bank, production data, existing volume migration or deployment was tested.
