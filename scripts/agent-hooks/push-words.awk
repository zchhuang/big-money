# Splits a shell command into its simple commands, one per output line, the
# way the shell reads them, for git-guard.sh's push-to-main check:
#
# - a command ends at an unquoted ; | || & && ( ) or newline;
# - `&` in a redirection (2>&1, >&2, &>file) does not end a command;
# - quotes are removed and quoted text is kept whole, so `--opt='a;b'` stays
#   in its command and `"main"` reads as main; whitespace inside quotes (or
#   escaped with a backslash) becomes \037, so a quoted phrase stays one word;
# - a backslash quotes the next character, and backslash-newline is removed
#   (joined with nothing, as the shell does);
# - unquoted tabs become spaces.
#
# It does not expand anything ($(...), variables, aliases); it only has to
# find the words of each `git push`.

{ text = (NR == 1) ? $0 : text "\n" $0 }

function emit() {
  print current
  current = ""
}

function space_for(c) {
  return (c == "\n" || c == "\t") ? " " : c
}

# Inside quotes, whitespace is not a word break: it becomes \037, so quoted
# text such as "x -f" stays one word and is not read as a -f flag.
function quoted(c) {
  return (c == " " || c == "\n" || c == "\t") ? "\037" : c
}

END {
  n = length(text)
  current = ""
  quote = ""
  for (i = 1; i <= n; i++) {
    c = substr(text, i, 1)
    if (quote == "'") {
      if (c == "'") quote = ""
      else current = current quoted(c)
      continue
    }
    if (quote == "\"") {
      if (c == "\"") { quote = ""; continue }
      if (c == "\\" && i < n) {
        d = substr(text, i + 1, 1)
        if (d == "\n") { i++; continue }
        if (d == "\"" || d == "\\" || d == "$" || d == "`") {
          i++
          current = current d
          continue
        }
      }
      current = current quoted(c)
      continue
    }
    if (c == "\\" && i < n) {
      i++
      d = substr(text, i, 1)
      if (d != "\n") current = current quoted(d)
      continue
    }
    if (c == "'" || c == "\"") { quote = c; continue }
    if (c == "\t") { current = current " "; continue }
    # Subshells and command substitutions: ( and ) also end a command.
    if (c == ";" || c == "\n" || c == "(" || c == ")") { emit(); continue }
    if (c == "|") {
      if (substr(text, i + 1, 1) == "|") i++
      emit()
      continue
    }
    if (c == "&") {
      before = (i > 1) ? substr(text, i - 1, 1) : ""
      after = substr(text, i + 1, 1)
      if (before == ">" || after == ">") { current = current c; continue }
      if (after == "&") i++
      emit()
      continue
    }
    current = current c
  }
  emit()
}
