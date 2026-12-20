#!/bin/sh
# Agent hook (PostToolUse on Edit/Write). When a file under brain/ is added or
# removed, rebuilds brain/index.md as bare [[wikilinks]] grouped by folder.
# Ported from poteto/brainmaxxing (MIT); portable to BSD and GNU tools.

. "$(dirname "$0")/common.sh"
require_jq advisory

file=$(jq -r '.tool_input.file_path // empty')
case "$file" in
  *brain/*) ;;
  *) exit 0 ;;
esac

ROOT=$(resolve_repo_root)
BRAIN="$ROOT/brain"
INDEX="$BRAIN/index.md"
[ -f "$INDEX" ] || exit 0

disk=$(cd "$BRAIN" && find . -name '*.md' ! -path './index.md' -type f | sed 's|^\./||; s|\.md$||' | LC_ALL=C sort)
indexed=$(sed -n 's/.*\[\[\([^]]*\)\]\].*/\1/p' "$INDEX" | LC_ALL=C sort)
[ "$disk" = "$indexed" ] && exit 0

printf '%s\n' "$disk" | awk '
  NF == 0 { next }
  {
    n = index($0, "/")
    if (n == 0) { other[++no] = $0; next }
    dir = substr($0, 1, n - 1)
    if (!(dir in seen)) { seen[dir] = 1; order[++nd] = dir }
    files[dir] = files[dir] "- [[" $0 "]]\n"
  }
  END {
    print "# Brain"
    for (i = 1; i <= nd; i++) {
      d = order[i]
      printf "\n## %s\n\n%s", toupper(substr(d, 1, 1)) substr(d, 2), files[d]
    }
    if (no > 0) {
      print "\n## Other\n"
      for (i = 1; i <= no; i++) print "- [[" other[i] "]]"
    }
  }
' > "$INDEX.tmp" && mv "$INDEX.tmp" "$INDEX"
