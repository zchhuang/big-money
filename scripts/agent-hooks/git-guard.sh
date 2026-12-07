#!/bin/sh
# Shared agent guard for shell/Bash commands (Claude PreToolUse[Bash],
# Codex PreToolUse[^Bash$], Cursor beforeShellExecution via adapter).
#
# Deterministically enforces the project's git-safety, gh and workspace rules
# that used to live as prose in AGENTS.md / .github/agents/pr-and-commit-rules.md.
# Reads the command from `.tool_input.command` on stdin. Exit code 2 + stderr
# blocks the call and feeds the reason back to the agent.
#
# Best-effort by design: it catches the honest mistakes agents actually make
# (plain push-to-main, a forgotten [AI] commit prefix, --no-verify, yarn in a
# workspace, a `gh pr create`/`edit` whose body is not a described change,
# checked through pr-description-required.sh). It does NOT try to defend against deliberate evasion via unusual
# shell forms (git global options before the subcommand, `git commit -F`/`-C`/
# `--amend`, etc.) — CI and branch protection are the real gates for what lands.

block() {
  echo "$1" >&2
  exit 2
}

# A missing jq gets its own actionable block, distinct from the
# malformed-payload block below.
. "$(dirname "$0")/common.sh"
require_jq

# Fail closed: a malformed payload (jq parse failure) blocks rather than allows.
payload=$(cat)
cmd=$(printf '%s' "$payload" | jq -r '.tool_input.command // empty' 2>/dev/null) ||
  block "Blocked: could not parse the hook payload (.tool_input.command)."
[ -z "$cmd" ] && exit 0
# The directory the command runs in, when the harness says (Claude: `.cwd`).
cmd_cwd=$(printf '%s' "$payload" | jq -r '.cwd // empty' 2>/dev/null)

# Enforce: always run yarn from the repo root, never in a child workspace.
# Catch cd/pushd into a package dir, or `yarn --cwd packages/...`.
case "$cmd" in
  *"cd packages/"* | *"cd ./packages/"* | *"cd packages "* | *"cd ./packages "* | \
    *"pushd packages/"* | *"pushd ./packages/"* | *"pushd packages "* | *"pushd ./packages "* | \
    *"yarn --cwd packages/"* | *"yarn --cwd ./packages/"* | *"yarn --cwd packages "* | *"yarn --cwd ./packages "* | \
    *"yarn --cwd=packages/"* | *"yarn --cwd=./packages/"* | *"yarn --cwd=packages "* | *"yarn --cwd=./packages "*)
    case "$cmd" in
      *yarn*)
        block "Blocked: run yarn from the repo root, not a child workspace (AGENTS.md). Use 'yarn workspace <name> <cmd>' from the root instead." ;;
    esac ;;
esac

# Never create GitHub issues from the shell — filing an issue is a human
# decision (.github/agents/pr-and-commit-rules.md). Requires `gh` as a whole
# token followed by "issue create", matching the real CLI form
# (`gh [flags] issue create …`); like the git checks below this is best-effort,
# not evasion-proof (a hand-rolled `gh api` call is out of scope).
case " $cmd " in
  *" gh "*"issue create"*)
    block "Blocked: agents must not create GitHub issues — filing an issue is a human decision (.github/agents/pr-and-commit-rules.md). Share the proposed issue title and body with the user instead." ;;
esac

# A PR opened or re-described from the shell gets the same description check as
# one opened through the GitHub MCP tool: the body must come from
# `--body-file PATH` (or `-F PATH`), which pr-description-required.sh then
# reads. A `gh pr create` without one (inline `--body`, `--fill`, the editor)
# is refused, and so is `gh pr edit --body`; a `gh pr edit` that leaves the
# body alone is not checked. gh-pr-body-files.awk finds the calls; its header
# says what counts as a call and what is out of scope. A relative path is
# resolved from the session's working directory, and a leading `~/`, `$HOME/`,
# `${HOME}/`, `$TMPDIR/` or `${TMPDIR}/` is expanded; other variables are not. A `cd`
# earlier in the same command is not followed, and a body file written by the
# same command is checked as it was before the command ran.
pr_calls=$(printf '%s\n' "$cmd" | awk -f "$(dirname "$0")/gh-pr-body-files.awk") ||
  block "Blocked: could not read the gh pr command (scripts/agent-hooks/gh-pr-body-files.awk)."
if [ -n "$pr_calls" ]; then
  while IFS= read -r pr_call; do
    pr_kind=${pr_call%% *}
    pr_body_file=''
    case "$pr_call" in *" "*) pr_body_file=${pr_call#* } ;; esac
    [ "$pr_kind" = edit-inline ] &&
      block "Blocked: change a PR description with 'gh pr edit --body-file <file>' so it can be checked (.github/agents/pr-and-commit-rules.md)."
    [ -n "$pr_body_file" ] ||
      block "Blocked: open PRs with 'gh pr create --body-file <file>' so the description can be checked (.github/agents/pr-and-commit-rules.md). Write the filled-in template to a file first."
    case "$pr_body_file" in
      /*) ;;
      "~/"*) pr_body_file="$HOME/${pr_body_file#\~/}" ;;
      '$HOME/'*) pr_body_file="$HOME/${pr_body_file#\$HOME/}" ;;
      '${HOME}/'*) pr_body_file="$HOME/${pr_body_file#\$\{HOME\}/}" ;;
      '$TMPDIR/'*) pr_body_file="${TMPDIR:-/tmp}/${pr_body_file#\$TMPDIR/}" ;;
      '${TMPDIR}/'*) pr_body_file="${TMPDIR:-/tmp}/${pr_body_file#\$\{TMPDIR\}/}" ;;
      *) [ -n "$cmd_cwd" ] && pr_body_file="$cmd_cwd/$pr_body_file" ;;
    esac
    sh "$(dirname "$0")/pr-description-required.sh" --file "$pr_body_file" || exit 2
  done <<EOF
$pr_calls
EOF
fi

# Everything below only applies to actual git invocations. Match `git` as a
# whole token (not a substring) so commands that merely mention git — e.g.
# `rg "git config" AGENTS.md` — aren't falsely blocked.
is_git=0
set -f
for tok in $cmd; do
  [ "$tok" = "git" ] && {
    is_git=1
    break
  }
done
set +f
[ "$is_git" -eq 1 ] || exit 0

# Never skip git hooks.
case "$cmd" in
  *--no-verify* | *--no-gpg-sign*)
    block "Blocked: skipping git hooks (--no-verify/--no-gpg-sign) is forbidden." ;;
esac

# Never change git config (reads are fine).
case "$cmd" in
  *"git config"*)
    case "$cmd" in
      *--get* | *--list* | *" -l "* | *" -l") ;;
      *) block "Blocked: 'git config' changes are forbidden." ;;
    esac ;;
esac

# Never force-push or push to main/master.
# Read the command the way the shell will: backslash-newline continuations
# are removed (joined with nothing, so `ma\<newline>in` is `main`), tabs
# separate words like spaces, and quotes around a ref do not hide it.
nl='
'
push_cmd=$cmd
while :; do
  case "$push_cmd" in
    *"\\$nl"*) push_cmd="${push_cmd%%"\\$nl"*}${push_cmd#*"\\$nl"}" ;;
    *) break ;;
  esac
done
push_cmd=$(printf '%s' "$push_cmd" | tr '\t' ' ' | tr -d "\"'")
case "$push_cmd" in
  *"git push"*)
    case "$push_cmd" in
      *--force* | *" -f "* | *" -f")
        block "Blocked: force push only on explicit user request. Use --force-with-lease and confirm with the user first." ;;
    esac
    # Match main/master only as a whole ref/token (padding avoids matching
    # branches like "maintenance" or "main-feature"). Also catch explicit
    # refspecs like `HEAD:refs/heads/main` / `origin refs/heads/master`.
    # Look only at each `git push` command's own words (up to the next
    # ; & | or newline), so a later `gh pr create --base main` in the same
    # call is not mistaken for a push to main.
    rest=$push_cmd
    while :; do
      case "$rest" in
        *"git push"*) rest=${rest#*git push} ;;
        *) break ;;
      esac
      seg=${rest%%[;&|
]*}
      case " $seg " in
        *" main "* | *" master "* | *":main "* | *":master "* | \
          *" refs/heads/main "* | *" refs/heads/master "* | \
          *":refs/heads/main "* | *":refs/heads/master "*)
          block "Blocked: never push to main/master. Push the feature branch instead." ;;
      esac
    done ;;
esac

# Commit messages must start with [AI].
case "$cmd" in
  *"git commit"*)
    # The [AI] rule applies to the commit subject, which git takes from the
    # FIRST -m/--message flag (later -m flags become body paragraphs, e.g. a
    # Co-Authored-By trailer). ${var#pattern} strips the shortest matching
    # prefix, i.e. finds the first occurrence; when both flag spellings are
    # present, the longer remainder is the one whose flag came first.
    rest=''
    case "$cmd" in
      *" --message"*)
        rest=${cmd#*" --message"}
        rest=${rest#=} ;;
    esac
    case "$cmd" in
      *" -m"*)
        m_rest=${cmd#*" -m"}
        [ ${#m_rest} -gt ${#rest} ] && rest=$m_rest ;;
    esac
    # First line of the remainder tells us the message form. An empty result
    # means no inline message (editor/--amend/-F) — left alone.
    first=$(printf '%s\n' "$rest" | sed -n '1s/^[[:space:]]*//p')
    msg=''
    case "$first" in
      *'$('*'<<'*)
        # Heredoc via command substitution: -m "$(cat <<'EOF' ... EOF)".
        # The subject is the first non-blank line of the heredoc body (git's
        # default cleanup strips leading blank lines).
        msg=$(printf '%s\n' "$rest" | sed -n '2,$p' |
          sed -n '/[^[:space:]]/{s/^[[:space:]]*//;p;q;}') ;;
    esac
    # Inline string: strip one leading quote, truncate at the next quote
    # (good enough for a prefix check). Also the fallback when the heredoc
    # pattern matched but no body line followed — e.g. a single-line <<<
    # here-string — so a statically unknowable message fails closed instead
    # of slipping past as empty.
    [ -n "$msg" ] || msg=$(printf '%s\n' "$first" | sed "s/^['\"]//; s/['\"].*//")
    case "$msg" in
      "" | "[AI]"*) ;;
      *) block "Blocked: commit messages must start with '[AI]'. Got: $msg" ;;
    esac ;;
esac

exit 0
