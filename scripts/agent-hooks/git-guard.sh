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
  # Also `(git`, `$(git`, `` `git `` (a subshell or substitution) and a path
  # such as /usr/bin/git, or a quoted command (`bash -c 'git …'`).
  case "$tok" in
    git | *"(git" | '`git' | */git | "'git" | '"git')
      is_git=1
      break ;;
  esac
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
#
# Two checks, and either one blocks. The first is the original whole-command
# check, so the guard is never weaker than it was: the only change is that
# gh's own `--base main` / `--head main` (a PR's target, not a push) no longer
# counts, so `git push -u origin feat && gh pr create --base main` is allowed.
# The second reads each simple command separately and catches pushes the
# first misses (a quoted "main", `(git push origin main)`, `git -C dir push`,
# a word split across lines, xargs fed from stdin). Gaps in the second check
# can only make the guard less strict than it could be, never less strict
# than the first check.
case "$cmd" in
  *"git push"*)
    # Only a flag that is its own word inside a `gh … pr …` command, with no
    # `;`, `&`, `|` or newline between them, is a PR target. A word that merely
    # ends in -B/-H (`feat-B main`) or a flag in a git push (`-o -H main`) is
    # left alone. The loop rewrites one flag per pass until none is left.
    whole_cmd=$(printf '%s\n' "$cmd" |
      sed -E -e ':a' \
        -e 's/((^|[^A-Za-z0-9_./-])gh[[:space:]]([^;&|]*[[:space:]])?pr[[:space:]]([^;&|]*[[:space:]])?)(--base|--head|-B|-H)(=|[[:space:]]+)(main|master)([^A-Za-z0-9_./-]|$)/\1\5\6pr-target\8/' \
        -e 'ta')
    case "$whole_cmd" in
      *--force* | *" -f "* | *" -f")
        block "Blocked: force push only on explicit user request. Use --force-with-lease and confirm with the user first." ;;
    esac
    case " $whole_cmd " in
      *" main "* | *" master "* | *":main "* | *":master "* | \
        *" refs/heads/main "* | *" refs/heads/master "* | \
        *":refs/heads/main "* | *":refs/heads/master "*)
        block "Blocked: never push to main/master. Push the feature branch instead." ;;
    esac ;;
esac
# push-words.awk prints each simple command on its own line, read the way the
# shell reads it (quotes removed, continuations joined, comments dropped,
# heredoc bodies as plain lines, redirections such as 2>&1 kept inside their
# command), so only a push command's own words are checked: a later
# `gh pr create --base main` in the same call is not a push to main, and
# `git push 2>&1 origin main` still is.
case "$cmd" in
  # Not *push*: a continuation can split the word (`pu\<newline>sh`).
  *git*)
    push_cmds=$(printf '%s\n' "$cmd" | awk -f "$(dirname "$0")/push-words.awk") ||
      block "Blocked: could not read the git push command (scripts/agent-hooks/push-words.awk)."
    while IFS= read -r seg; do
      # Find the words `git … push` anywhere in the command, so wrappers
      # (sudo, env, time, xargs, !, if/then/do, {) do not hide a push. A
      # quoted phrase is one word (push-words.awk joins its spaces with
      # \037), so a commit message that mentions "git push … main" is not
      # read as a push. Between git and push, git's own options are skipped
      # (-C dir, -c key=value, --git-dir=…). Globbing is off so a word is
      # never expanded.
      state=none
      has_xargs=
      set -f
      for word in $seg; do
        case "$state" in
          none | git)
            case "$state:$word" in
              none:xargs | none:*/xargs) has_xargs=1 ;;
              *:git | *:*/git) state=git ;;
              git:push)
                state=push
                # xargs adds refs read from stdin, which this check never
                # sees as words after `push`.
                [ -n "$has_xargs" ] && is_push_from_stdin=1 ;;
              git:-C | git:-c | git:--git-dir | git:--work-tree | \
                git:--namespace | git:--exec-path)
                state=gitarg ;;
              git:-*) ;;
              *) state=none ;;
            esac ;;
          gitarg) state=git ;;
          optarg) state=push ;;
          push)
            case "$word" in
              # The next word is an option's value, not a ref or a flag.
              -o | --push-option | --repo | --receive-pack | --exec)
                state=optarg ;;
              # Force: --force*, -f alone or among combined short flags
              # (-uf), or a +refspec (`git push origin +feat` force-pushes).
              --force*) is_force=1 ;;
              --*) ;;
              -*f* | +*) is_force=1 ;;
              # main/master only as a whole ref (not "maintenance"),
              # including refspecs like `HEAD:refs/heads/main`.
              main | master | *:main | *:master | refs/heads/main | \
                refs/heads/master | *:refs/heads/main | \
                *:refs/heads/master)
                is_main=1 ;;
            esac ;;
        esac
      done
      set +f
      if [ -n "${is_force:-}" ]; then
        block "Blocked: force push only on explicit user request. Use --force-with-lease and confirm with the user first."
      fi
      if [ -n "${is_main:-}" ]; then
        block "Blocked: never push to main/master. Push the feature branch instead."
      fi
    done <<EOF
$push_cmds
EOF
    # Under xargs the refs come from stdin (a pipe, here-string or heredoc),
    # so fall back to main's whole-command check: block if main or master
    # appears anywhere as a whole name.
    if [ -n "${is_push_from_stdin:-}" ] &&
      printf '%s\n' "${whole_cmd:-$cmd}" | grep -Eq '(^|[^A-Za-z0-9_./-])(main|master)([^A-Za-z0-9_./-]|$)'; then
      block "Blocked: never push to main/master. Push the feature branch instead."
    fi
    ;;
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
