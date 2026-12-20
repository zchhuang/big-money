#!/bin/sh
# Checks auto-index-brain.sh and inject-brain.sh against a scratch vault.
# Run from anywhere: sh scripts/agent-hooks/tests/brain-index.test.sh
# Exits non-zero if any case fails. Needs jq.
cd "$(dirname "$0")/../../.." || exit 1
hooks=$(pwd)/scripts/agent-hooks
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/brain/principles" "$tmp/brain/codebase"
printf '# Brain\n' > "$tmp/brain/index.md"
printf '# A\n' > "$tmp/brain/principles/a-rule.md"
printf '# B\n' > "$tmp/brain/codebase/b-gotcha.md"
printf '# P\n' > "$tmp/brain/principles.md"
fail=0

check() {
  if [ "$1" = "$2" ]; then echo "ok  $3"; else echo "FAIL  $3"; echo "--- expected"; echo "$2"; echo "--- got"; echo "$1"; fail=1; fi
}

run_index() {
  printf '{"tool_input":{"file_path":"%s"}}' "$1" | CLAUDE_PROJECT_DIR="$tmp" sh "$hooks/auto-index-brain.sh"
}

run_index "$tmp/src/app.ts"
check "$(cat "$tmp/brain/index.md")" "# Brain" "a file outside brain/ leaves the index alone"

run_index "$tmp/brain/codebase/b-gotcha.md"
expected="# Brain

## Codebase

- [[codebase/b-gotcha]]

## Principles

- [[principles/a-rule]]

## Other

- [[principles]]"
check "$(cat "$tmp/brain/index.md")" "$expected" "a brain edit rebuilds the index, grouped by folder"

before=$(cat "$tmp/brain/index.md")
printf '# A, edited\n' > "$tmp/brain/principles/a-rule.md"
run_index "$tmp/brain/principles/a-rule.md"
check "$(cat "$tmp/brain/index.md")" "$before" "editing an existing note keeps the index unchanged"

out=$(CLAUDE_PROJECT_DIR="$tmp" sh "$hooks/inject-brain.sh" | sed -n 3p)
check "$out" "# Brain" "inject-brain prints the index"

exit $fail
