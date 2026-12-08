#!/bin/sh
# Checks pr-description-required.sh and the `gh pr create` branch of
# git-guard.sh. Run from anywhere: sh scripts/agent-hooks/tests/pr-description.test.sh
# Exits non-zero if any case fails. Needs jq.
cd "$(dirname "$0")/../../.." || exit 1
hook=scripts/agent-hooks/pr-description-required.sh
guard=scripts/agent-hooks/git-guard.sh
T="$(cat .github/PULL_REQUEST_TEMPLATE.md)"
GOOD="## Description

Adds the thing.

## Related issue(s)

None

## Testing

- verified: yarn test"
fail=0

report() {
  if [ "$1" = "$2" ]; then r=ok; else r=FAIL; fail=1; fi
  echo "$r  $3: expected $2, got $1"
}

body_case() {
  printf '%s' "$1" | sh "$hook" >/dev/null 2>&1
  report $? "$2" "$3"
}

json_body() {
  jq -n --arg b "$1" '{tool_input:{body:$b}}'
}

body_case "$(json_body '')" 2 "empty body"
body_case "$(json_body '

  ')" 2 "whitespace-only body"
body_case '{}' 2 "no body field"
body_case '{"tool_input":{"body":null}}' 2 "null body"
# update_pull_request: a new body is checked; an update without one is not.
body_case '{"tool_name":"mcp__github__update_pull_request","tool_input":{"title":"x"}}' 0 "update without a body"
body_case "$(jq -n --arg b "$T" '{tool_name:"mcp__github__update_pull_request",tool_input:{body:$b}}')" 2 "update to the untouched template"
body_case "$(jq -n --arg b "$GOOD" '{tool_name:"mcp__github__update_pull_request",tool_input:{body:$b}}')" 0 "update to a real description"
body_case "$(json_body 'x')" 2 "body with no sections"
body_case "$(json_body "$T")" 2 "untouched template"
body_case "$(json_body "$T
.")" 2 "template plus a stray line"
body_case "$(json_body "## Description

Adds the thing.

## Testing

<!-- What did you test? -->")" 2 "Testing only has a comment"
body_case "$(json_body "## Description
<!-- a
multi-line comment -->
## Testing
verified")" 2 "Description only has a multi-line comment"
body_case "$(json_body "$GOOD")" 0 "real description"
filled=$(printf '%s\n' "$T" | awk '{ print } /^## (Description|Testing)$/ { print ""; print "Real text." }')
body_case "$(json_body "$filled")" 0 "filled-in template with its comments kept"
body_case 'not json' 0 "unparseable payload (fails open)"

tmp=$(mktemp)
printf '%s' "$GOOD" > "$tmp"
sh "$hook" --file "$tmp" >/dev/null 2>&1
report $? 0 "--file with a real description"
sh "$hook" --file .github/PULL_REQUEST_TEMPLATE.md >/dev/null 2>&1
report $? 2 "--file with the template"
sh "$hook" --file /nonexistent >/dev/null 2>&1
report $? 2 "--file that does not exist"

guard_case() {
  jq -n --arg c "$1" '{tool_input:{command:$c}}' | sh "$guard" >/dev/null 2>&1
  report $? "$2" "git-guard: $1"
}

guard_case "gh pr create --title x --body hi" 2
guard_case "gh pr create --fill" 2
guard_case "gh pr create --title x --body-file $tmp" 0
guard_case "gh pr create -F $tmp" 0
guard_case "gh pr create --body-file=$tmp" 0
guard_case "gh pr create --body-file \"$tmp\"" 0
guard_case "gh pr create --body-file=.github/PULL_REQUEST_TEMPLATE.md" 2
guard_case "gh pr create --body-file /nonexistent" 2
guard_case "gh pr view 7" 0
guard_case "git status && gh pr create --title x --body-file $tmp" 0
guard_case "git status; gh pr create --title x --body hi" 2

# Text that only mentions the command is not an invocation.
guard_case "git commit -m \"[AI] Make gh pr create require a body file\"" 0
guard_case "echo 'run gh pr create later'" 0
# Prefixed and aliased forms are still real invocations.
guard_case "GH_REPO=a/b gh pr create --title x --body hi" 2
guard_case "env GH_DEBUG=1 gh pr create --title x --body hi" 2
guard_case "command gh pr create --title x --body hi" 2
guard_case "time gh pr create --title x --body hi" 2
guard_case "/opt/homebrew/bin/gh pr create --title x --body hi" 2
guard_case "gh pr new --title x --body hi" 2
guard_case "GH_REPO=a/b gh pr create --title x --body-file $tmp" 0
# A call split over lines is read whole.
guard_case "gh pr create \\
  --title x \\
  --body-file $tmp" 0
guard_case "gh pr create \\
  --title x \\
  --body hi" 2
# A trailing backslash on the last line must not hide the call.
guard_case "gh pr create --title x --body hi \\" 2
# A later mention of the command does not move where the call is read.
guard_case "gh pr create --body-file $tmp --title \"[AI] Make gh pr create require a body file\"" 0
guard_case "gh pr create --body-file $tmp && echo 'gh pr create done'" 0
guard_case "gh pr create -F $tmp --title \"Use gh pr new instead\"" 0
# A forged body file inside a quoted title is not a flag.
guard_case "gh pr create --body hi --title \"x gh pr create --body-file $tmp\"" 2
guard_case "gh pr create --title \"a -F b\" --body-file $tmp" 0
# Every real call is checked, not only the last.
guard_case "gh pr create --body hi; gh pr create --body-file $tmp" 2
# Global gh flags and wrappers before the call.
guard_case "gh -R a/b pr create --title x --body hi" 2
guard_case "gh --repo a/b pr create --title x --body-file $tmp" 0
guard_case "sudo gh pr create --title x --body hi" 2
guard_case "env -i gh pr create --title x --body hi" 2
# A quoted separator in a commit message is not a call.
guard_case "git commit -m \"[AI] Fix hook; gh pr create now needs a body file\"" 0
guard_case "grep 'gh pr create' scripts/agent-hooks/git-guard.sh" 0
# Heredocs: an apostrophe in the body does not hide a later call, and a
# mention inside the heredoc is not a call.
guard_case "cat > /tmp/b.md <<'EOF'
This doesn't work
EOF
gh pr create --title x --body hi" 2
guard_case "cat > /tmp/b.md <<-EOF
	it's fine
	EOF
gh pr create --title x --body hi" 2
guard_case "cat > /tmp/notes.md <<EOF
Run gh pr create --title x when ready
EOF" 0
guard_case "echo \$((1<<2)); gh pr create --title x --body hi" 2
# Command substitution inside double quotes is code.
guard_case "url=\"\$(gh pr create --title x --body hi)\"" 2
guard_case "url=\"\`gh pr create --title x --body hi\`\"" 2
guard_case "url=\"\$(gh pr create --title x --body-file $tmp)\"" 0
guard_case "echo \"\$(date) gh pr create is mentioned\"" 0
# ANSI-C quoting.
guard_case "echo \$'\\'' ; gh pr create --body hi" 2
# Comments: an apostrophe in a comment does not hide a later call, and a
# mention inside a comment is not a call. `$#` is not a comment.
guard_case "# We'll open the PR now
gh pr create --title x --body hi" 2
guard_case "echo hi # don't worry
gh pr create --title x --body hi" 2
guard_case "# gh pr create --title x --body hi" 0
guard_case "echo \$# 'a'; gh pr create --title x --body hi" 2
# An attached -F value, and $HOME / $TMPDIR at the start of the path.
guard_case "gh pr create --title x -F$tmp" 0
guard_case "gh pr create --title x -F.github/PULL_REQUEST_TEMPLATE.md" 2
env_body="$HOME/.git-guard-env-body.$$.md"
cp "$tmp" "$env_body"
guard_case "gh pr create --title x --body-file \$HOME/.git-guard-env-body.$$.md" 0
guard_case "gh pr create --title x --body-file \"\${HOME}/.git-guard-env-body.$$.md\"" 0
rm -f "$env_body"
tmpdir_body="${TMPDIR:-/tmp}/git-guard-tmpdir-body.$$.md"
cp "$tmp" "$tmpdir_body"
TMPDIR=${TMPDIR:-/tmp} guard_case "gh pr create --title x --body-file \"\$TMPDIR/git-guard-tmpdir-body.$$.md\"" 0
rm -f "$tmpdir_body"
# Comments elsewhere on a line, and a comment apostrophe before a commit.
guard_case "echo hi  # see (gh pr create docs)" 0
guard_case "ls # then; gh pr create later" 0
guard_case "# Push first (gh pr create comes after review)
git status" 0
guard_case "# it's done
git commit -m \"[AI] Don't block (gh pr create calls) in messages\"" 0
# A backslash-quoted heredoc delimiter, here-strings and arithmetic shifts.
guard_case "cat > x.sh <<\\EOF
gh pr create --fill
EOF" 0
guard_case "cat <<< hi
gh pr create --fill" 2
guard_case "echo \$((a<<b))
gh pr create --fill" 2
guard_case "(( x = 1 << y ))
gh pr create --fill" 2
# timeout, xargs and case arms.
guard_case "timeout 60 gh pr create --fill" 2
guard_case "timeout -k 5 60s gh pr create --fill" 2
guard_case "echo | xargs gh pr create --fill" 2
guard_case "echo | xargs -n 1 gh pr create --fill" 2
guard_case "case 1 in 1) gh pr create --fill;; esac" 2
# The `)` closing an unquoted `$(…)` ends a call but does not start one.
guard_case "echo \$(date) gh pr create" 0
guard_case "url=\$(gh pr create --title x --body-file $tmp)" 0
guard_case "url=\$(gh pr create --title x --body hi)" 2
# An escaped space before `#` is not a comment; `#` inside `\${…}` is not one.
guard_case "gh pr create --title Fix\\ #123 --body-file $tmp" 0
guard_case "gh pr create --title Fix\\ #123 --body hi" 2
guard_case "echo \${x// #/y}; gh pr create --fill" 2
# A stray `((` (nested subshells) does not stop a later heredoc being masked.
guard_case "((cd a) && (cd b) )
cat > notes.md <<EOF
gh pr create --fill
EOF" 0
# Pushing a branch and opening its PR against main in one command reads as a
# push to main (as on main): run the push and `gh pr create` separately.
guard_case "git push -u origin feat && gh pr create --base main --title x --body-file $tmp" 2
guard_case "git push origin main && gh pr create --title x --body-file $tmp" 2
guard_case "git push origin feat; git push origin main" 2
guard_case "git push origin \\
  main" 2
guard_case "git push -u origin \\
  feat && gh pr create --base main --title x --body-file $tmp" 2
# A continuation inside a word joins it, as the shell does.
guard_case "git push origin ma\\
in" 2
guard_case "git pu\\
sh origin main" 2
guard_case "git push origin	main" 2
guard_case "git push origin \"main\"" 2
# Redirections and quoted separators are part of the push, not its end.
guard_case "git push 2>&1 origin main" 2
guard_case "git push &>/dev/null origin main" 2
guard_case "git push --push-option='a;b' origin main" 2
guard_case "git push --push-option=\"a|b\" origin main" 2
guard_case "git push origin feat 2>&1 && gh pr create --base main --title x --body-file $tmp" 2
guard_case "git commit -m \"[AI] fix main; push later\" && git push origin feat" 0
guard_case "git push origin feat 2>&1 | tee push.log" 0
guard_case "git push origin feat \\\\
main" 0
guard_case "git push -f origin feat" 2
guard_case "git push origin feat; git push --force origin feat" 2
guard_case "git push -uf origin feat" 2
guard_case "git push origin +main" 2
guard_case "(git push origin main)" 2
guard_case "GIT_TRACE=1 git push origin main" 2
# Words inside other commands or inside quotes are not push arguments.
guard_case "git commit -m \"[AI] Do not git push to main\" && git push origin feat" 0
guard_case "git commit -m \"[AI] Add -f\" && git push origin feat" 0
guard_case "git log --grep=\"git push -f\"" 0
guard_case "git push origin feat -o \"x -f\"" 0
guard_case "git push --follow-tags origin feat" 0
# Wrappers and keywords do not hide a push.
for wrapped in "sudo git push origin main" "env git push origin main" \
  "env FOO=1 git push origin main" "command git push origin main" \
  "exec git push origin main" "nohup git push origin main" \
  "time git push origin main" "timeout 60 git push origin main" \
  "! git push origin main" "echo x | xargs git push origin main" \
  "if true; then git push origin main && echo ok; fi" \
  "for b in x; do git push origin main && echo; done" \
  "{ git push origin main || true; }" \
  "if git push origin main && true; then :; fi" \
  "sudo git push -f origin feat" "time git push --force origin feat" \
  "xargs git push --force origin feat" "! git push --force origin feat" \
  "if true; then git push --force origin feat; fi" \
  "git -C ../repo push origin main" "/usr/bin/git push origin main" \
  "git push origin main>/dev/null"; do
  guard_case "$wrapped" 2
done
# An apostrophe in a comment or heredoc does not swallow a later push.
guard_case "# it's time
git push origin main" 2
guard_case "echo hi # don't worry
git push origin main" 2
guard_case "cat > f <<EOF
it's fine
EOF
git push origin main" 2
guard_case "cat > f <<'EOF'
it's fine
EOF
git push --force origin feat" 2
guard_case "echo \${x#'}; git push origin main" 2
# A heredoc body can be run by a shell, so a push in it still counts.
guard_case "sh <<EOF
git push origin main
EOF" 2
# A ref fed through stdin to xargs, or in a here-string, still counts.
guard_case "echo main | xargs git push origin" 2
guard_case "xargs git push origin <<< main" 2
guard_case "printf 'master\\n' | xargs -n1 git push origin" 2
guard_case "echo feat | xargs git push origin" 0
# The whole-command floor catches pushes the per-command reader misparses
# ($'…\'…' leaves it inside a quote). Nothing is exempt from it, so option
# values that pose as a gh command (`--repo gh --repo pr --repo -B main`)
# cannot hide the ref.
guard_case "echo \$'it\\'s'; git push origin main" 2
guard_case "echo \$'it\\'s'; git push origin --set-upstream my-B main" 2
guard_case "echo \$'it\\'s'; git push origin -o -H main" 2
guard_case "git status; bash -c 'git push origin wip-B main ; true'" 2
guard_case "git status; eval \"git push origin -o --base main \"" 2
guard_case "gh pr create --base main --body-file $tmp; bash -c 'git push origin -o -B main '" 2
guard_case "git branch --show-current | xargs git push -u origin && gh pr create --base main --body-file $tmp" 2
guard_case "echo --repo gh --repo pr --repo -B main | xargs git push origin" 2
guard_case "echo \$'it\\'s'; git push origin --repo gh --repo pr --repo -B main" 2
guard_case "git status; eval \"git push origin -o gh -o pr -o -H main \"" 2
# Opening the PR against main in its own command is fine.
guard_case "gh pr create --base main --title x --body-file $tmp" 0
# Option values and other refs are not force flags or pushes to main.
guard_case "git push origin feat -o -xf" 0
guard_case "git push origin main:feat" 0
guard_case "git -c core.x=1 push origin feat" 0
# Shell keywords before the call.
guard_case "if true; then gh pr create --title x --body hi; fi" 2
guard_case "for i in 1; do gh pr create --title x --body hi; done" 2
guard_case "{ gh pr create --title x --body hi; }" 2
guard_case "! gh pr create --title x --body hi" 2
# gh pr edit: an inline body is refused, a body file is checked, other edits pass.
guard_case "gh pr edit 7 --body hi" 2
guard_case "gh pr edit 7 --body-file $tmp" 0
guard_case "gh pr edit 7 --body-file .github/PULL_REQUEST_TEMPLATE.md" 2
guard_case "gh pr edit 7 --title \"[AI] New title\"" 0
guard_case "gh pr edit 7 --add-label bug" 0
# ~/ is expanded.
home_body="$HOME/.git-guard-test-body.$$.md"
cp "$tmp" "$home_body"
guard_case "gh pr create --title x --body-file ~/.git-guard-test-body.$$.md" 0
rm -f "$home_body"

# Quoted paths with spaces, and relative paths resolved from the payload cwd.
spaced_dir=$(mktemp -d)
printf '%s' "$GOOD" > "$spaced_dir/my body.md"
guard_case "gh pr create --title x --body-file \"$spaced_dir/my body.md\"" 0
guard_case "gh pr create --title x -F '$spaced_dir/my body.md'" 0
jq -n --arg c "gh pr create --title x --body-file 'my body.md'" --arg d "$spaced_dir" \
  '{cwd:$d, tool_input:{command:$c}}' | sh "$guard" >/dev/null 2>&1
report $? 0 "git-guard: relative body file resolved from cwd"
printf '%s' "$T" > "$spaced_dir/template.md"
jq -n --arg c "gh pr create --title x --body-file template.md" --arg d "$spaced_dir" \
  '{cwd:$d, tool_input:{command:$c}}' | sh "$guard" >/dev/null 2>&1
report $? 2 "git-guard: relative template body file resolved from cwd"
# The Cursor adapter forwards cwd, so the same relative path works there.
cursor_out=$(jq -n --arg c "gh pr create --title x --body-file 'my body.md'" --arg d "$spaced_dir" \
  '{cwd:$d, command:$c}' | sh .cursor/hooks/guard-shell.sh | jq -r .permission)
report "$cursor_out" allow "cursor adapter: relative body file resolved from cwd"
rm -rf "$spaced_dir"

rm -f "$tmp"
exit $fail
