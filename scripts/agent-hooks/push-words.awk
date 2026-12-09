# Splits a shell command into its simple commands, one per output line, the
# way the shell reads them, for git-guard.sh's push-to-main check:
#
# - a command ends at an unquoted ; | || & && ( ) ` or newline;
# - `&` in a redirection (2>&1, >&2, &>file) does not end a command, and
#   < and > are set apart as their own words (so `main>/dev/null` has the
#   word main);
# - quotes are removed and quoted text is kept whole: whitespace inside
#   quotes (or escaped with a backslash) becomes \037, so a quoted phrase
#   such as a commit message stays one word, `--opt='a;b'` stays in its
#   command, and `"main"` reads as main;
# - a backslash quotes the next character, and backslash-newline is removed
#   (joined with nothing, as the shell does);
# - a `#` comment is skipped to the end of its line;
# - heredoc bodies (<<WORD, <<-WORD, <<'WORD') are printed line by line as
#   plain text, quotes and all, since a body can be fed to a shell;
# - inside ${...} quotes and # are literal;
# - unquoted tabs become spaces.
#
# It does not expand anything ($(...) contents are split like any command,
# variables and aliases are not resolved); it only has to find the words of
# each `git push`.

{ text = (NR == 1) ? $0 : text "\n" $0 }

function emit() {
  print current
  current = ""
}

function quoted(c) {
  return (c == " " || c == "\n" || c == "\t") ? "\037" : c
}

function is_word_start(pos,    p) {
  if (pos == 1) return 1
  p = substr(text, pos - 1, 1)
  return p == " " || p == "\t" || p == "\n" || p == ";" || p == "&" ||
    p == "|" || p == "(" || p == ")" || p == "`"
}

# Reads a heredoc delimiter starting at position pos (after << or <<-).
# Sets delim_end to the position after it; returns the delimiter word.
function read_delimiter(pos,    word, c, q) {
  while (substr(text, pos, 1) == " " || substr(text, pos, 1) == "\t") pos++
  word = ""
  q = ""
  while (pos <= n) {
    c = substr(text, pos, 1)
    if (q != "") {
      if (c == q) q = ""
      else word = word c
    } else if (c == "'" || c == "\"") {
      q = c
    } else if (c == "\\") {
      pos++
      word = word substr(text, pos, 1)
    } else if (c ~ /[ \t\n;&|<>()]/) {
      break
    } else {
      word = word c
    }
    pos++
  }
  delim_end = pos
  return word
}

# Prints the heredoc bodies queued on the line that just ended; i is at
# that line's newline. Leaves i at the newline before the next command line.
function read_bodies(    k, line, nl_at, check) {
  for (k = 1; k <= ndelims; k++) {
    while (i < n) {
      nl_at = index(substr(text, i + 1), "\n")
      line = nl_at ? substr(text, i + 1, nl_at - 1) : substr(text, i + 1)
      i = nl_at ? i + nl_at : n
      check = line
      if (strip_tabs[k]) sub(/^\t+/, "", check)
      if (check == delims[k]) break
      gsub(/\t/, " ", line)
      print line
    }
  }
  ndelims = 0
}

END {
  n = length(text)
  current = ""
  quote = ""
  braces = 0
  ndelims = 0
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
    if (braces > 0) {
      if (c == "{") braces++
      else if (c == "}") braces--
      current = current quoted(c)
      continue
    }
    if (c == "\\" && i < n) {
      i++
      d = substr(text, i, 1)
      if (d != "\n") current = current quoted(d)
      continue
    }
    if (c == "$" && substr(text, i + 1, 1) == "{") {
      braces = 1
      current = current "${"
      i++
      continue
    }
    if (c == "#" && is_word_start(i)) {
      while (i < n && substr(text, i + 1, 1) != "\n") i++
      continue
    }
    if (c == "'" || c == "\"") { quote = c; continue }
    if (c == "\t") { current = current " "; continue }
    # A here-string (<<<) feeds the next word to the command; it is not a
    # heredoc. Keep it apart so the word stays in this command.
    if (c == "<" && substr(text, i + 1, 2) == "<<") {
      current = current " <<< "
      i += 2
      continue
    }
    if (c == "<" && substr(text, i + 1, 1) == "<") {
      i += 2
      strip = 0
      if (substr(text, i, 1) == "-") { strip = 1; i++ }
      word = read_delimiter(i)
      ndelims++
      delims[ndelims] = word
      strip_tabs[ndelims] = strip
      current = current " << "
      i = delim_end - 1
      continue
    }
    if (c == "\n") {
      emit()
      if (ndelims > 0) read_bodies()
      continue
    }
    if (c == ";" || c == "(" || c == ")" || c == "`") { emit(); continue }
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
    if (c == ">" || c == "<") { current = current " " c " "; continue }
    current = current c
  }
  emit()
}
