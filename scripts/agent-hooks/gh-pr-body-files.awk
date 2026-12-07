# Finds the `gh pr create` / `gh pr new` / `gh pr edit` calls in a shell
# command and prints one line per call:
#   create <path>   a create call and its --body-file / -F value
#   create          a create call with no body file
#   edit <path>     an edit call that sets the body from a file
#   edit-inline     an edit call that sets the body inline (--body / -b)
# Edit calls that leave the body alone print nothing.
#
# Used by git-guard.sh. Run as: awk -f gh-pr-body-files.awk (command on stdin).
#
# The command is read whole. Backslash-newline continuations are joined, then
# quoted text is masked, so a mention of `gh pr create` inside a quoted string
# (a commit message, an echo, a PR title) is not a call, and a flag spelled
# inside a quoted title is not a flag. A call counts at the start of a line or
# after `;`, `&`, `|`, `(` or a backtick, optionally behind `VAR=value`
# assignments, `env`, `command`, `time`, `exec`, `nohup`, `sudo` or `nice`
# (with their options), with gh given by path, and with gh's global flags
# before `pr`. Best-effort, not evasion-proof: `sh -c "…"` and `eval` are not
# followed.

BEGIN { RS = "\001" }

{ text = text $0 }

END {
  # Join continuations: a backslash right before a newline.
  gsub(/\\\n/, "", text)
  masked = mask(text)
  n = split(text, lines, "\n")
  split(masked, mlines, "\n")
  for (i = 1; i <= n; i++) scan(lines[i], mlines[i])
}

# Replace the contents of quoted strings with "x", keeping every offset.
function mask(s,    out, i, c, q, len) {
  out = ""; q = ""; len = length(s)
  for (i = 1; i <= len; i++) {
    c = substr(s, i, 1)
    if (q == "") {
      if (c == "\\" && i < len) { out = out c substr(s, i + 1, 1); i++; continue }
      if (c == "'" || c == "\"") q = c
      out = out c
    } else if (c == q) {
      q = ""; out = out c
    } else if (q == "\"" && c == "\\" && i < len) {
      out = out "xx"; i++
    } else {
      out = out (c == "\n" ? c : "x")
    }
  }
  return out
}

function scan(line, mline,    pre, call, start, seg, mseg, end, kind) {
  pre = "(^|[;&|(`])[[:space:]]*(([A-Za-z_][A-Za-z0-9_]*=[^[:space:]]*|env|command|time|exec|nohup|sudo|nice|-[^[:space:]]*)[[:space:]]+)*([^[:space:];&|()`]*/)?gh([[:space:]]+-[^[:space:]]+([[:space:]]+[^-[:space:];&|][^[:space:];&|]*)?)*[[:space:]]+pr[[:space:]]+"
  call = pre "(create|new|edit)([[:space:]]|$)"
  while (match(mline, call)) {
    start = RSTART + RLENGTH
    seg = substr(mline, RSTART, RLENGTH)
    kind = (seg ~ /edit([[:space:]]|$)$/) ? "edit" : "create"
    line = substr(line, start); mline = substr(mline, start)
    # The call ends at the next unquoted command separator.
    end = match(mline, /[;&|`]/) ? RSTART - 1 : length(mline)
    report(kind, substr(line, 1, end), substr(mline, 1, end))
    line = substr(line, end + 1); mline = substr(mline, end + 1)
  }
}

function report(kind, args, margs,    flag, rest, value, inline) {
  flag = "(^|[[:space:]])(--body-file|-F)(=|[[:space:]]+)"
  if (match(margs, flag)) {
    rest = substr(args, RSTART + RLENGTH)
    if (rest ~ /^"/) { rest = substr(rest, 2); value = substr(rest, 1, index(rest, "\"") - 1) }
    else if (rest ~ /^'/) { rest = substr(rest, 2); value = substr(rest, 1, index(rest, "'") - 1) }
    else { match(rest, /^[^[:space:]]*/); value = substr(rest, 1, RLENGTH) }
    print kind " " value
    return
  }
  inline = "(^|[[:space:]])(--body|-b)(=|[[:space:]]|$)"
  if (kind == "edit") { if (margs ~ inline) print "edit-inline"; return }
  print "create"
}
