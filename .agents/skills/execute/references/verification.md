# Verification

The bar is the Definition of Done in `AGENTS.md`; the `verify-done` skill is the procedure. Every result below comes from a run after the last change.

## Always

- `yarn typecheck` and `yarn lint:fix`, from the repository root.
- The tests for the changed code, named by file: `yarn workspace <workspace> run test <path>`. The `troubleshooting-actual-dev` skill has the exact commands.
- New behavior has a test that fails without it.
- `python3 scripts/agent_files.py check` when agent files changed.

## User-visible changes

- `yarn start:test-server`, sign up, open `/dev/demo`, and drive the changed flow, with `verify-big-money` once it exists, otherwise `playwright-cli`. Never 5006.
- Before and after screenshots per `.github/agents/pr-and-commit-rules.md`.

## Scope check

- `git diff --stat` matches the planned scope.
- Every checklist item of the phase or todo is addressed, or listed as not done.
