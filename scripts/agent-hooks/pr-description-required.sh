#!/bin/sh
# Shared agent guard for pull-request descriptions, wired for Claude
# (PreToolUse), Codex (PreToolUse) and Cursor (beforeMCPExecution via adapter)
# on the GitHub MCP `create_pull_request` and `update_pull_request` tools (an
# update is checked only when it sets a body), and called by git-guard.sh for
# `gh pr create`/`edit --body-file PATH`. `gh api` requests to the pulls
# endpoints are not checked.
#
# A pull request is the audit log for a change, so agents must describe it: the
# body has to fill in the Description and Testing sections of the repo's
# template (.github/PULL_REQUEST_TEMPLATE.md), with before/after screenshots for
# visual changes (AGENTS.md / pr-and-commit-rules.md). Blocks (exit 2 + stderr)
# if the body is missing, empty, the pristine template, or has no text of its
# own under "## Description" or "## Testing" (HTML comments do not count).
# Whether a change is visual cannot be checked here; that part of the rule is
# on the author and the reviewer.
#
# Usage: as a hook, the PR payload arrives as JSON on stdin and the body is
# `.tool_input.body`; with `--file PATH` the body is read from that file.
# Tests: sh scripts/agent-hooks/tests/pr-description.test.sh

block() {
  echo "$1" >&2
  exit 2
}

message="Blocked: describe the change. Fill in the Description and Testing sections of the PR template (.github/PULL_REQUEST_TEMPLATE.md), and add before/after screenshots for visual changes; leave the Checklist boxes for the human (AGENTS.md). (scripts/agent-hooks/pr-description-required.sh)"

. "$(dirname "$0")/common.sh"

if [ "${1:-}" = "--file" ]; then
  [ -r "${2:-}" ] || block "Blocked: cannot read the PR body file '${2:-}'. (scripts/agent-hooks/pr-description-required.sh)"
  body=$(cat "$2")
else
  input=$(cat)
  # A missing jq fails closed here.
  require_jq
  # Fail open only when jq cannot parse the payload at all. A parsed payload
  # with no body (absent or null) is a PR with no description, which is what
  # this hook exists to stop.
  printf '%s' "$input" | jq -e . >/dev/null 2>&1 || exit 0
  # An update that leaves the description alone has nothing to check.
  if printf '%s' "$input" | jq -e '.tool_name == "mcp__github__update_pull_request" or .tool_name == "mcp__codex_apps__github_update_pull_request"' >/dev/null &&
    [ "$(printf '%s' "$input" | jq -r '.tool_input | has("body") and .body != null')" != true ]; then
    exit 0
  fi
  body=$(printf '%s' "$input" | jq -r '.tool_input.body // ""')
fi

# Canonicalise: drop CR, strip per-line trailing whitespace, and trim leading and
# trailing blank lines, so only meaningful content differences remain.
canon() {
  printf '%s\n' "$1" | awk '
    { sub(/[[:space:]]+$/, ""); lines[NR] = $0 }  # also strips a trailing CR
    END {
      s = 1; e = NR
      while (s <= e && lines[s] == "") s++
      while (e >= s && lines[e] == "") e--
      for (i = s; i <= e; i++) print lines[i]
    }'
}

# Print the non-blank lines of one "## <name>" section with HTML comments
# removed, so the template's own guidance comments do not count as content.
section_text() {
  printf '%s\n' "$1" | awk -v want="## $2" '
    {
      line = $0; sub(/\r$/, "", line); out = ""
      while (line != "") {
        if (incomment) {
          i = index(line, "-->")
          if (i == 0) { line = "" } else { line = substr(line, i + 3); incomment = 0 }
        } else {
          i = index(line, "<!--")
          if (i == 0) { out = out line; line = "" }
          else { out = out substr(line, 1, i - 1); line = substr(line, i + 4); incomment = 1 }
        }
      }
      if (out ~ /^## /) { sub(/[[:space:]]+$/, "", out); insec = (out == want); next }
      if (insec && out ~ /[^[:space:]]/) print out
    }'
}

[ -n "$(canon "$body")" ] || block "$message"

# The untouched template needs no check of its own: its sections hold only
# HTML comments, so the section checks below refuse it.
[ -n "$(section_text "$body" Description)" ] || block "$message"
[ -n "$(section_text "$body" Testing)" ] || block "$message"
exit 0
