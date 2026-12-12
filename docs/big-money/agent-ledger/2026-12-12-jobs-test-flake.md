# 2026-12-12 — Flaky job-error test (`claude/jobs-test-flake`)

- **Scope:** `packages/sync-server/src/jobs/jobs.test.ts`, "stops at a permanent
  error with its action, and stores no message from other errors".
- **Cause:** the test checks that stored jobs never contain the leaked
  account number `1234`. Job IDs are random hex UUIDs, so about one run in
  several hundred an ID contained `1234` and the test failed (seen on the
  coordinator's check of PR #75: `…cdd5d123481b`).
- **Change:** the marker is `q-1234`, which a hex ID cannot contain.
- **Checks:** the jobs test file passes; it reruns cleanly.
