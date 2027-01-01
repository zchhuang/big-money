# PR and Commit Rules for AI Agents

This file lists the PR and commit rules you have to apply yourself.

## Reviewed merge

Use this procedure when the user authorizes merging the current task into
`main`, including by standing instruction. A narrower request takes priority.
Only the lead agent publishes. Reviewers and workers report back to the lead.

1. Fetch `origin`, check the entire branch diff against `origin/main` for unrelated
   commits and follow the Definition of Done. Push the task branch. Open a ready
   PR using the rules below or update the existing PR for that head and base.
2. Record the remote PR head SHA and merge base. In a clean checkout of that
   head, spawn a fresh read-only subagent without the author's chat. Give it
   the base, head, PR and the
   [canonical review prompt](../../.agents/skills/review-diff/references/review-prompt.md).
   Ask it to challenge the PR's claims, exercise failure paths with disposable
   fixtures and report concrete defects with evidence. No edits or posts.
3. Check the findings and GitHub feedback using `receive-review`. Fix confirmed
   defects and relevant CI failures, add regression tests and push new commits.
   Explain declined findings with evidence. Repeat checks and independent
   review on every changed head. If the base advances, reassess interactions
   and integrate relevant changes without rewriting history.
4. Confirm the PR still targets `main`, the head matches the reviewed SHA,
   relevant checks passed, and no blocking review or required approval remains.
   A missing review or pending check cannot count as a pass. Use GitHub's
   normal merge with the expected head SHA. Never bypass protections or
   force-push. Leave the PR open if blocked and explain why.
5. Fetch again and verify the merged PR's resulting commit is in `origin/main`.
   Report the PR link, branch, reviewed head, merge commit and check results.
   Preserve other worktrees and branches.

## Pull Request Rules

### `[AI]` prefix on PR titles

Start every pull request title with `[AI]`. No hook checks PR titles, so apply
it yourself; the prefix is how AI-authored PRs are told apart in triage.

- `[AI] Fix type error in account validation`: correct
- `Fix type error in account validation`: missing the prefix

### Describe the change: the PR is the audit log

A pull request is the record of what changed, why, and how it was checked. Fill
in the template (`.github/PULL_REQUEST_TEMPLATE.md`) yourself, in English. The
`pr-description-required.sh` hook blocks a PR whose body is missing, empty, the
untouched template, or has no text of its own under Description or Testing. It
runs on the GitHub MCP tools (`create_pull_request`, and `update_pull_request`
when it sets a body) and, through `git-guard.sh`, on
`gh pr create --body-file <file>` and `gh pr edit --body-file <file>`. A
`gh pr create` without a body file and a `gh pr edit --body` are refused. The
shell check is best-effort: `gh api` requests to the pulls endpoints, `sh -c`
and `eval` are not checked (`scripts/agent-hooks/gh-pr-body-files.awk` lists
what it reads and what is out of scope). Whether the text is any good is still
on you and the reviewer.

- **Description:** what the change does and why, the decisions it makes, and
  anything deliberately left out. Name the workstream (W1–W9) when there is one.
- **Related issue(s):** link any that exist; otherwise write "None".
- **Testing:** every claim with a status, as in the Definition of Done:
  `verified` with the command or the steps you took, `unverified` with the
  reason, or `awaiting results` with what it waits on. Paste the result lines
  that matter (for example the test summary), not whole logs.
- **Checklist:** leave every box unchecked. The boxes are the human's own
  attestation that they reviewed and tested the change.

### Keep private data out of the PR

This repository is public, and a PR body, its screenshots, and the evidence
files it links are published the moment they are posted. Everything in them
uses demo or fixture data (sign in to a dev build and open `/dev/demo`).
Never include:

- real accounts, balances, transactions, payees, or other personal details;
- secrets: passwords, API keys, access tokens, Plaid secrets, `.env` values;
- Plaid item IDs, account IDs, or access tokens, even from a sandbox;
- output from a run against a real budget or a real bank link
  (`actual categorize`, Plaid syncs). Rerun on the demo budget, or describe the
  result without the data.

When the Testing section quotes command output, check each pasted line against
this list first.

### Visual proof for anything a user can see

Any change to what renders (layout, color, type, copy on screen, icons, a new
or changed screen) needs before and after screenshots in the PR body.

- **Pairs:** the same screen, viewport, mode, and data before and after. Take
  "before" from the base branch, not from memory or an old capture.
- **Coverage:** desktop and phone widths when both are affected, and both
  Normal and Late modes when colors change. Label each image with screen,
  width, and mode.
- **Data:** demo or fixture data only, as in
  [Keep private data out of the PR](#keep-private-data-out-of-the-pr).
- **Storage:** commit the images under `docs/pr-evidence/<short-change-name>/`
  as `before-<screen>-<width>.jpg` and `after-<screen>-<width>.jpg` (add
  `-late` for Late mode; PNG is fine too), and embed
  them in the PR body with links pinned to that commit
  (`https://github.com/<owner>/<repo>/blob/<sha>/<path>?raw=true`), so the
  record survives later changes.
- **When you can't:** if a screen can't be reached (for example it needs a real
  bank login), say so in Testing and mark that screen `unverified`.

Pure refactors and server-only changes need no screenshots; say "No visual
change" in Testing.

## Mac and iPhone builds run by hand

PR checks build the Linux and Windows apps only, because GitHub often has no Mac
runner for this repository. When a change touches `packages/desktop-electron`,
`packages/mobile-client` or their build scripts, start the Mac builds on the
branch and give the result in Testing:

```bash
gh workflow run mac-builds.yml --ref <branch>
```

If no runner picks them up, mark the Mac and iPhone builds `unverified`.

## Do not create GitHub issues

**Agents must never create GitHub issues.** Filing an issue is a human
decision — neither the GitHub MCP tools (`issue_write` with method `create`)
nor the `gh` CLI (`gh issue create`) may be used to open one; agent hooks
block both. If you believe an issue should exist, share the proposed title
and body with the user and let them file it. Updating existing issues (and
commenting on them) remains allowed.

## GitHub comment, review and issue prefix

**Prefix everything you post to GitHub with the robot emoji 🤖** — pull-request
and issue comments, pull-request reviews (including inline review comments), and
the title and body of issues you edit. This keeps agent-authored content
visibly marked. It does **not** change PR titles (still `[AI] …`), PR
descriptions (they follow the template and end with the generated-by line), or
commit messages (still `[AI] …`).

Write the text normally; just make sure 🤖 is the first character (for issues,
on both the title and the body).

This applies only to comments **you** author — bots like CodeRabbit post under
their own identity and are not affected.
