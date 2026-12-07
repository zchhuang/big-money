#!/bin/sh
# Cursor `beforeMCPExecution` adapter.
#
# Dispatches github MCP calls to the matching shared guard(s) in
# scripts/agent-hooks/: comment/review/issue writers must be 🤖-prefixed
# (github-comment-style.sh), issue_write must not create issues
# (no-issue-create.sh), and create_pull_request / update_pull_request must
# describe the change (pr-description-required.sh).
# Cursor input on stdin: { tool_name, tool_input, ... }. Output on stdout:
# { permission: "allow" | "deny", userMessage, agentMessage }.

# jq is a hard prerequisite — even deny() below needs it to build JSON — so
# fail closed with a static deny instead of emitting nothing at all.
command -v jq >/dev/null 2>&1 || {
  printf '%s\n' '{"permission":"deny","userMessage":"Blocked by repo policy","agentMessage":"The agent hooks require jq, which was not found on PATH. Install jq (https://jqlang.org) and retry."}'
  exit 0
}

input=$(cat)
# `CDPATH= cd` is an intentional empty-env prefix (not an assignment); silence the
# SC1007 false positive shellcheck raises for it.
# shellcheck disable=SC1007
ROOT=$(CDPATH= cd "$(dirname "$0")/../.." && pwd)

allow() {
  printf '%s\n' '{"permission":"allow"}'
  exit 0
}
deny() {
  jq -n --arg m "$1" \
    '{permission:"deny", userMessage:"Blocked by repo policy", agentMessage:$m}'
  exit 0
}

# Pick the guard(s) for this tool; wave known non-GitHub tools by. Fail closed
# on a malformed payload (jq parse failure / missing .tool_name), matching
# guard-shell.sh — a payload we can't read must not bypass the GitHub guards.
tool=$(printf '%s' "$input" | jq -re '.tool_name' 2>/dev/null) ||
  deny "Invalid Cursor hook payload: could not read .tool_name."
case "$tool" in
  mcp__github__issue_write)
    guards="no-issue-create.sh github-comment-style.sh" ;;
  mcp__github__add_issue_comment | \
    mcp__github__add_comment_to_pending_review | \
    mcp__github__add_reply_to_pull_request_comment | \
    mcp__github__pull_request_review_write | \
    mcp__github__sub_issue_write)
    guards=github-comment-style.sh ;;
  mcp__github__create_pull_request | mcp__github__update_pull_request)
    guards=pr-description-required.sh ;;
  *) allow ;;
esac

# Each guard reads the same `.tool_input.*` payload Cursor passes, so forward it
# unchanged; the first guard to object wins. Exit 0 allows, exit 2 + stderr is a
# real policy denial. Fail closed on any other exit (matching guard-shell.sh) so
# a broken/missing guard can't silently disable enforcement; the message marks
# it as an execution problem. (Each guard exit-0s when there is nothing to
# enforce. On a payload jq cannot parse, github-comment-style.sh and
# no-issue-create.sh fail closed, while pr-description-required.sh fails open;
# the tool_name read above has already refused such a payload here.)
for guard in $guards; do
  status=0
  err=$(printf '%s' "$input" | "$ROOT/scripts/agent-hooks/$guard" 2>&1) || status=$?
  case "$status" in
    0) ;;
    2) deny "$err" ;;
    *) deny "$guard failed (exit $status): $err" ;;
  esac
done
allow
