---
name: committing-actual-changes
description: Use whenever creating, drafting, finalizing, or amending a git commit or a pull request in the Actual Budget repo (actualbudget/actual) — including phrases like "commit this", "make a commit", "stage and commit", "open a PR", "create a pull request", "send this for review", "push these changes", "ship it", "submit a PR", "raise a PR", or any time finishing implementation work in this repo where committing or opening a PR is the natural next step. Also trigger when the user mentions the `[AI]` prefix, the PR template, git hooks, or `--no-verify` in this repo. The repo enforces strict, non-obvious rules for AI-generated contributions (mandatory `[AI]` prefix on every commit message and PR title, a filled-in PR description with before/after screenshots for visual changes, never skipping hooks, specific git-safety constraints, a pre-commit quality checklist) and not following them produces commits and PRs that have to be redone or manually fixed by a maintainer.
---

# Committing Changes in actualbudget/actual

Before creating any git commit or pull request in this repo, read:

**`.github/agents/pr-and-commit-rules.md`**

It is the authoritative source for the rules you must apply yourself: the `[AI]` PR-title prefix, filling in the PR description and testing as an audit log, and before/after screenshots for visual changes. The mechanical commit/git rules are enforced by tooling and aren't restated there. Read it on every commit/PR session so any updates are picked up automatically.

## Architecture Before Publishing

For code changes, apply the Module Responsibilities sections in `AGENTS.md` and
`CODE_REVIEW_GUIDELINES.md` before committing and pushing. Trace affected paths to
verify the model, service, repository, projection, and transport responsibilities;
resolve task-related violations and retain authorization/atomicity coverage.
Small modules need only the layers their behavior requires.

## The one rule worth restating

Every commit message and every pull request title MUST begin with `[AI]`. Commit messages are checked by the git-guard hook (a missing prefix is blocked before the commit lands), so the one that needs _your_ attention is the PR title — nothing checks it for you, and the cost of forgetting it is high since the PR has to be renamed by hand. Examples:

- `[AI] Fix type error in account validation` — correct
- `Fix type error in account validation` — wrong, missing prefix

The PR-template rule and the rest live in the rules file. Read it before each commit/PR rather than relying on this skill's summary, because the rules file evolves and this skill deliberately does not restate it.

## Why this matters

Maintainers triage AI-authored contributions separately, and the `[AI]` prefix is what makes that triage fast — it also drives the automatic `"AI generated"` PR label, so getting the prefix right is the one action that gates the whole triage path. Without it the PR looks like a normal human contribution and the wrong review process gets applied. The PR description is the project's audit log: months later it is how anyone finds out what a change did, why, and what was actually checked. That is why Testing marks each claim verified or unverified rather than implying everything was tested, why visual changes carry before/after screenshots, and why the Checklist boxes stay unchecked for the human who reviews the change.

The rules file is short. Read it.
