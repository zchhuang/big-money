# PR and Commit Rules for AI Agents

This file lists the PR and commit rules you have to apply yourself.

## Pull Request Rules

### `[AI]` prefix on PR titles

**ALL pull request titles MUST be prefixed with `[AI]`** — you have to apply it
yourself.

**Examples:**

- `[AI] Fix type error in account validation`
- `Fix type error in account validation` (MISSING PREFIX — NOT ALLOWED)

### Describe the change: the PR is the audit log

A pull request is the record of what changed, why, and how it was checked. Fill
in the template (`.github/PULL_REQUEST_TEMPLATE.md`) yourself, in English. The
`pr-description-required.sh` hook blocks a PR whose body is missing, empty, the
untouched template, or has no text of its own under Description or Testing. It
runs on the GitHub MCP tool and, through `git-guard.sh`, on
`gh pr create --body-file <file>` and `gh pr edit --body-file <file>`. A
`gh pr create` without a body file and a `gh pr edit --body` are refused. The
shell check is best-effort: it does not follow `sh -c` or `eval`
(`scripts/agent-hooks/gh-pr-body-files.awk` lists what it reads). Whether the
text is any good is still on you and the reviewer.

- **Description:** what the change does and why, the decisions it makes, and
  anything deliberately left out. Name the workstream (W1–W9) when there is one.
- **Related issue(s):** link any that exist; otherwise write "None".
- **Testing:** every claim with a status, as in the Definition of Done:
  `verified` with the command or the steps you took, `unverified` with the
  reason, or `awaiting results` with what it waits on. Paste the result lines
  that matter (for example the test summary), not whole logs.
- **Checklist:** leave every box unchecked. The boxes are the human's own
  attestation that they reviewed and tested the change.

### Visual proof for anything a user can see

Any change to what renders (layout, color, type, copy on screen, icons, a new
or changed screen) needs before and after screenshots in the PR body.

- **Pairs:** the same screen, viewport, mode, and data before and after. Take
  "before" from the base branch, not from memory or an old capture.
- **Coverage:** desktop and phone widths when both are affected, and both
  Normal and Late modes when colors change. Label each image with screen,
  width, and mode.
- **Data:** demo or fixture data only ("Try the demo" in the app). Never real
  accounts, balances, payees, or personal details; this repository is public.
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
