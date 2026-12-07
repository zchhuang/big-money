#!/bin/sh
# Shared agent guard for pull-request creation, wired for Claude (PreToolUse),
# Codex (PreToolUse) and Cursor (beforeMCPExecution via adapter).
#
# A pull request is the audit log for a change, so agents must describe it: the
# body has to fill in the Description and Testing sections of the repo's
# template (.github/PULL_REQUEST_TEMPLATE.md), with before/after screenshots for
# visual changes (AGENTS.md / pr-and-commit-rules.md). Reads `.tool_input.body`
# on stdin and blocks (exit 2 + stderr) if the body is empty or is still the
# pristine template. Whether a change is visual cannot be checked here; that
# part of the rule is on the author and the reviewer.
#
# Comparison ignores cosmetic differences only: CR/LF, trailing whitespace per
# line, and leading/trailing blank lines.

block() {
  echo "$1" >&2
  exit 2
}

input=$(cat)

. "$(dirname "$0")/common.sh"
# A missing jq fails closed here; the fail-open below is only for payloads jq
# itself can't make sense of.
require_jq

# Resolve the repo root regardless of which agent invoked us, then the template.
ROOT=$(resolve_repo_root)
template="$ROOT/.github/PULL_REQUEST_TEMPLATE.md"

# If we can't find the template, fail open — never block PR creation just because
# the comparison baseline is missing.
[ -f "$template" ] || exit 0

# Fail open when there's no body to compare: a parse failure or an absent/null
# `.tool_input.body` must not wedge PR creation. (The Cursor/Codex/Claude wiring
# still fails closed if THIS script can't execute at all.) `jq -re` exits
# non-zero for both cases; an empty-string body, however, is a real submission
# and still falls through to the template check below.
body=$(printf '%s' "$input" | jq -re '.tool_input.body' 2>/dev/null) || exit 0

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

message="Blocked: describe the change. Fill in the Description and Testing sections of the PR template (.github/PULL_REQUEST_TEMPLATE.md), and add before/after screenshots for visual changes; leave the Checklist boxes for the human (AGENTS.md). (scripts/agent-hooks/pr-description-required.sh)"

[ -n "$(canon "$body")" ] || block "$message"
[ "$(canon "$body")" = "$(canon "$(cat "$template")")" ] && block "$message"
exit 0
