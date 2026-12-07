---
description: What earns a test, what a real test looks like, and the patterns that make a test hollow.
paths:
  - '**/*.test.ts'
  - '**/*.test.tsx'
  - '**/*.test.mts'
  - '**/*.test.js'
  - '**/*.spec.js'
  - 'packages/desktop-client/e2e/**'
applies_to: When adding, changing or reviewing tests, and when adding behavior that needs one.
---

# Testing

A test exists to fail when the behavior breaks. A test that cannot fail, or that fails when nothing is broken, costs more than no test: it is read as protection.

## The one question

**What change to the code would make this test fail?** If the honest answer is "none", or "only a change to the test's own mocks", delete the test or make it real.

A second form, for tests of values: would this test fail after a deliberate, harmless change to the value? Then it is restating configuration. Delete it.

## What earns a test

In order of value:

1. Each entry point (route, command, job, public function of a package): one flow test through the real path.
2. Each branch that denies, rejects or refuses: a test that enters it.
3. Logic with real decisions in it: parsing, calculation, state transitions, ordering, idempotency.
4. Every bug fixed: the test that failed before the fix.

No quotas. Do not write a test per function or to move a coverage number. Test behavior through the public entry point; give a private helper its own test only when its logic is hard to reach from outside.

## Not worth testing

- Configuration literals: a threshold, a timeout, a default, a message string.
- Migration files. Test the up-down-up round trip and the schema invariants.
- Declarative definitions: dashboards, alerts, deployment manifests.
- Static styling.
- The exact wording of model output.
- Log lines.

## A real test

- **Real subject.** Construct the real class. Call the real endpoint. A test that asserts a patched class was called passes when the real constructor is broken.
- **Mock only the outside:** network services, the clock, paid APIs. Never the database when a test database exists. Never the unit under test. In interface tests, mock the network, never your own components, hooks or client.
- **Assert outcomes, not call sequences:** return values, stored state, what crossed the system boundary. Assert on an interaction only at a true side-effect boundary. If a change that preserves behavior breaks the test, the test is coupled to the implementation.
- **For an endpoint, assert three things:** the response; the stored state, read back independently (a fresh connection or a second read path); the side effects (rows written, messages sent).
- **Seed distinct values and assert them.** Assert the specific row, its joined values, and what must be excluded. A check that the response has the right shape proves nothing.
- **Enter every deny branch.** A suite that only acts as the owner cannot detect a broken access check. Assert the denial and that nothing was written. Give the denied caller an equivalent resource of their own, so the denial comes from scoping and not from an empty account.
- **Audit every stub.** If the thing you patched writes rows or enforces a rule, it was not external, and the test now skips what it claims to cover.

## Weak assertions

Each of these needs strengthening or deleting:

- "was called", without the arguments
- "is not None", "is truthy", "is in the document", without the content
- equality with a literal copied from the code under test
- a snapshot nobody reads when it changes

## Prove the test can fail

- For a fix: run the test against the code before the fix and see it fail. Say in the PR that you did.
- For a new test: name the code change that would break it. For the riskiest ones, make that change, watch the test go red, and revert.
- A check that could pass with nothing running (a probe, a smoke test) gets a canary that must fail when the target is absent.

## When a test finds a bug

Do not pin the wrong behavior. Write the test for the right behavior and either fix the bug now or mark the test as an expected failure, strictly, so it turns red when the bug is fixed. Add a new case for new behavior; do not loosen an existing assertion. Strengthen a hollow test; do not delete it to get green.

## Determinism

- No fixed ids on shared state, no clock or random values in assertions, no dependence on test order.
- Restore anything global that a test changes.
- Test data is the smallest input that drives the path. Generate large inputs at test time; do not commit them.
- Shared resources: create with a unique prefix, delete by id in a `finally`, and report what could not be cleaned up.

## Layout

- The test for a module sits beside it with the same base name (`service.ts`, `service.test.ts`), so it can be found without searching. Playwright journeys live in `packages/desktop-client/e2e/`.
- The `describe` names the unit and each `it` states the scenario: `it('rejects a posted amount with the wrong scale')`.
- Related scenarios are parameters of one test, not copies.

## Choosing the layer

Use the lowest layer that proves the behavior: unit for pure logic, integration for anything that crosses a boundary, end-to-end only for a critical journey whose pieces already have their own tests. "It touches the server" is not a reason for an end-to-end test.

## Reporting a run

- Report the runner's own summary line, with executed and skipped counts. A green check is not a pass if the tests were skipped.
- Say what the run proves and what it does not: mocked, real, or not exercised.
- Never report a neighbouring path that works in place of the one that was asked about.
- Do not report "tests added: N". Report what each new test proves.

## Enforced by

- CI runs the suite; a skipped test in a required suite is reported.
- A reference check ("some test mentions this function") is not enforcement. It passes for a patched name. Do not build one and do not trust one.
- What no check catches: whether a test can fail. That is what the section above is for, and what a reviewer in a fresh context should look at first.
