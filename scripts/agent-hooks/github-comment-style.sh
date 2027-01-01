#!/bin/sh
# Shared agent guard for GitHub comments / reviews / issues, wired for Claude
# (PreToolUse), Codex (PreToolUse) and Cursor (beforeMCPExecution via adapter).
#
# Every comment, review or issue an agent posts to GitHub must be prefixed with
# the robot emoji 🤖, so agent-authored content is always visibly marked. Reads
# the text from `.tool_input.body` (and `.tool_input.title` for issues) on
# stdin; each non-empty field must start with 🤖 (after any leading whitespace),
# otherwise the call is blocked (exit 2 + stderr) so the agent fixes it.
#
# This only ever runs on the agent's own outgoing comments — bots like CodeRabbit
# post under their own identity and never pass through this hook.

block() {
  echo "$1" >&2
  exit 2
}

# A missing jq gets its own actionable block, distinct from the
# malformed-payload block below.
. "$(dirname "$0")/common.sh"
require_jq

input=$(cat)

# 🤖 = U+1F916, UTF-8 F0 9F A4 96. Build it from raw bytes so the prefix check is
# locale- and file-encoding-independent.
robot=$(printf '\360\237\244\226')

# Fail closed on a malformed payload — invalid JSON, or a missing/non-object
# `.tool_input` — matching git-guard.sh / guard-shell.sh, so a payload we can't
# read can't silently bypass the prefix check. A genuinely absent body/title
# within a valid `.tool_input` is fine (nothing to mark).
fields=$(printf '%s' "$input" | jq -e '.tool_input | objects' 2>/dev/null) ||
  block "Blocked: could not read the hook payload (.tool_input). (scripts/agent-hooks/github-comment-style.sh)"
# The Codex connector sends comment, review and per-file bodies separately.
printf '%s' "$fields" | jq -e --arg robot "$robot" '
  [.title, .body, .comment, .review, .message, .file_comments[]?.body]
  | all(. == null or (type == "string" and (test("^\\s*$") or (sub("^\\s+"; "") | startswith($robot)))))
' >/dev/null ||
  block "Blocked: GitHub comments, reviews and issue titles and bodies must start with 🤖. (scripts/agent-hooks/github-comment-style.sh)"

exit 0
