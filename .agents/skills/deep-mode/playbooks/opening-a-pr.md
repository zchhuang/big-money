### Opening a PR

Invoked at the end of every other playbook.

Work from a git worktree off trunk, and keep unrelated work out of it. Rebase into small, landable commits. Run the **tidy-diff** skill over the diff before commit, and follow the **committing-actual-changes** skill: `[AI]` titles and commits, the PR template, no real data.

Title: `[AI] <subject>`, naming a real symbol when one carries the change. Body: the repo's PR template, read as a one-minute briefing under 40 lines. Open the Description with why, then what changed, scope, tradeoffs (only rejected alternatives a reviewer would otherwise ask about) and blast radius. Testing holds the verification, each claim with its status.

Stack follow-ups by base branch. Open PRs ready, through the run's PR tool with `draft: false`. Without one, use `gh pr create --body-file <file>` without `--draft`. Opening a PR does not start a babysit.
