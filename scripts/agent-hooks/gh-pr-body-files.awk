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
# quoted text, heredoc bodies and `#` comments are masked, so a mention of
# `gh pr create` inside a quoted string (a commit message, an echo, a PR
# title), a heredoc or a comment is not a call, and a flag spelled inside a
# quoted title is not a flag. `$(…)` and backticks inside double quotes stay
# visible, and a `<<` inside `((…))` or a `<<<` here-string is not a heredoc.
# A call counts at the start of a line or after `;`, `&`, `|`, `(`, `)` (a
# `case` arm), `{` or a backtick, optionally behind `VAR=value` assignments,
# `env`, `command`, `time`, `timeout`, `xargs`, `exec`, `nohup`, `sudo` or
# `nice` (with their flags and numeric operands such as `timeout 60` or
# `xargs -n 1`), `then`, `do`, `else` or `!`, with gh given by path, and with
# gh's global flags before `pr`. `-F -` (body from stdin) has no file to check
# and is refused.
#
# Best-effort, not evasion-proof. This list is fixed: extend it only by moving
# an item into the recognised forms above, with a test.
#   - `sh -c "…"`, `bash -c`, `eval`, `watch`, `parallel`
#   - wrapper options that take a non-numeric value (`sudo -u name`,
#     `env -u VAR`)
#   - a quoted or variable command word (`"gh" pr create`, `$GH pr create`)
#   - combined short flags (`-bhi` for `-b hi`)
#   - `gh api` requests to the pulls endpoints (create or PATCH with a body)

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

# Output is built in chunks: appending one character at a time to a growing
# string takes time quadratic in the command's length.
function emit(t) {
  buf = buf t
  if (length(buf) >= 4096) { out = out buf; buf = "" }
}

# Replace the contents of quoted strings and heredoc bodies with "x", keeping
# every offset and newline. Inside double quotes, `$(…)` and backticks are code
# and stay visible. `$'…'` is a quote with backslash escapes.
function mask(s,    i, c, q, len, sp, qs, pd, ar, bd, lastesc, pending, \
              pendtab, j, d, line, nl, cmp) {
  out = ""; buf = ""; q = ""; len = length(s); sp = 0; pending = ""; ar = 0
  bd = 0; lastesc = -1
  for (i = 1; i <= len; i++) {
    c = substr(s, i, 1)
    if (q == "") {
      # Arithmetic never spans lines here; a stray `((` must not stick.
      if (c == "\n") ar = 0
      if (c == "\n" && pending != "") {
        # A heredoc body follows: mask lines until the delimiter line.
        emit(c); i++
        while (i <= len) {
          nl = index(substr(s, i), "\n")
          line = nl ? substr(s, i, nl - 1) : substr(s, i)
          cmp = line
          if (pendtab) sub(/^\t+/, "", cmp)
          if (cmp == pending) { emit(line); i += length(line) - 1; break }
          gsub(/./, "x", line); emit(line (nl ? "\n" : ""))
          i += length(line) + (nl ? 1 : 0)
        }
        if (i > len) break
        pending = ""
        continue
      }
      if (c == "\\" && i < len) {
        emit(c substr(s, i + 1, 1)); i++; lastesc = i; continue
      }
      # `${…}`: a `#` inside is an operator, not a comment.
      if (c == "$" && substr(s, i + 1, 1) == "{") { bd++; emit("${"); i++; continue }
      if (c == "}" && bd > 0) { bd--; emit(c); continue }
      # A comment starts at a `#` that begins a word: not after an escaped
      # character (`Fix\ #123`) and not inside `${…}`.
      if (c == "#" && bd == 0 && i - 1 != lastesc &&
          (i == 1 || substr(s, i - 1, 1) ~ /[ \t\n;&|(]/)) {
        # A comment runs to the end of the line; quotes in it mean nothing.
        nl = index(substr(s, i), "\n")
        line = nl ? substr(s, i, nl - 1) : substr(s, i)
        gsub(/./, "x", line); emit(line)
        i += length(line) - 1
        continue
      }
      # Arithmetic `((…))` and `$((…))`: a `<<` inside is a shift.
      if (substr(s, i, 2) == "((") { ar++; emit("(("); i++; continue }
      if (ar > 0 && substr(s, i, 2) == "))") { ar--; emit("))"); i++; continue }
      if (c == "<" && ar == 0 && substr(s, i, 2) == "<<" &&
          substr(s, i + 2, 1) != "<" && (i == 1 || substr(s, i - 1, 1) != "<")) {
        # Read the heredoc delimiter: <<[-] then 'word', "word", \word or word.
        j = i + 2; pendtab = 0
        if (substr(s, j, 1) == "-") { pendtab = 1; j++ }
        while (substr(s, j, 1) ~ /[ \t]/) j++
        d = substr(s, j)
        # A word starting with a letter, so `1<<2` is not a heredoc.
        if (match(d, /^'[^']*'|^"[^"]*"|^\\?[A-Za-z_][A-Za-z0-9_.-]*/) && RLENGTH > 0) {
          pending = substr(d, 1, RLENGTH)
          if (pending ~ /^['"]/) pending = substr(pending, 2, length(pending) - 2)
          else sub(/^\\/, "", pending)
          emit(substr(s, i, j - i + RLENGTH)); i = j + RLENGTH - 1
          continue
        }
      }
      if (c == "$" && substr(s, i + 1, 1) == "'") { emit("$'"); i++; q = "$"; continue }
      if (c == "'" || c == "\"") { q = c; emit(c); continue }
      # An unquoted `$(…)`: its closing `)` becomes "\002", which ends a call
      # inside it but, unlike a subshell's `)`, never starts one after it.
      if (c == "$" && substr(s, i + 1, 1) == "(" && substr(s, i + 2, 1) != "(") {
        sp++; pd[sp] = 0; qs[sp] = "u"; emit("$("); i++; continue
      }
      if (sp > 0) {
        if (c == "(") pd[sp]++
        else if (c == ")" && pd[sp] > 0) pd[sp]--
        else if (c == ")" && qs[sp] == "u") { sp--; emit("\002"); continue }
        else if ((c == ")" && qs[sp] == "(") || (c == "`" && qs[sp] == "`")) {
          q = "\""; sp--; emit(c); continue
        }
      }
      emit(c)
    } else if (q == "$") {
      if (c == "\\" && i < len) { emit("xx"); i++ }
      else if (c == "'") { q = ""; emit(c) }
      else emit(c == "\n" ? c : "x")
    } else if (c == q) {
      q = ""; emit(c)
    } else if (q == "\"" && c == "\\" && i < len) {
      emit("xx"); i++
    } else if (q == "\"" && (c == "`" || (c == "$" && substr(s, i + 1, 1) == "("))) {
      # Command substitution inside double quotes: its text is code.
      sp++; pd[sp] = 0; qs[sp] = (c == "`") ? "`" : "("
      if (c == "$") { emit("$("); i++ } else emit(c)
      q = ""
    } else {
      emit(c == "\n" ? c : "x")
    }
  }
  return out buf
}

function scan(line, mline,    pre, call, start, seg, mseg, end, kind) {
  # A wrapper's numeric operand (`timeout 60`, `xargs -n 1`, `nice -n 5`) is
  # skipped like a flag.
  pre = "(^|[;&|()`{])[[:space:]]*(([A-Za-z_][A-Za-z0-9_]*=[^[:space:]]*|env|command|time|timeout|xargs|exec|nohup|sudo|nice|then|do|else|!|-[^[:space:]]*|[0-9][0-9.]*[smhd]?)[[:space:]]+)*([^[:space:];&|()`]*/)?gh([[:space:]]+-[^[:space:]]+([[:space:]]+[^-[:space:];&|][^[:space:];&|]*)?)*[[:space:]]+pr[[:space:]]+"
  call = pre "(create|new|edit)([[:space:]]|$)"
  while (match(mline, call)) {
    start = RSTART + RLENGTH
    seg = substr(mline, RSTART, RLENGTH)
    kind = (seg ~ /edit([[:space:]]|$)$/) ? "edit" : "create"
    line = substr(line, start); mline = substr(mline, start)
    # The call ends at the next unquoted command separator, or the `)` that
    # closes a `$(…)` around it.
    end = match(mline, /[;&|`)\002]/) ? RSTART - 1 : length(mline)
    report(kind, substr(line, 1, end), substr(mline, 1, end))
    line = substr(line, end + 1); mline = substr(mline, end + 1)
  }
}

function report(kind, args, margs,    flag, rest, value, inline) {
  # `--body-file=x`, `--body-file x`, `-F x`, `-F=x` and `-Fx`.
  flag = "(^|[[:space:]])(--body-file(=|[[:space:]]+)|-F(=|[[:space:]]+)?)"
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
