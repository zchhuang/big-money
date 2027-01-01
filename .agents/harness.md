# Harness notes for ported skills

The skills ported from Lauren Tan's pstack, brainmaxxing and noodle use a few
harness-specific ideas. This page maps them for each harness Big Money uses. When
a skill and this page disagree with `AGENTS.md`, `AGENTS.md` wins.

## Codex quick start

- From the repository root, use `$deep-help` to choose a workflow, `$deep-mode`
  to run one, or `$port-claude-to-codex` to check for drift. In shared instructions,
  `/name` for a skill means `$name` in Codex. Built-in commands such as `/hooks`
  keep their slash. If a routed skill is absent from the automatic list, read
  its `.agents/skills/<name>/SKILL.md` only when authorized by the root guide.
- Start a fresh session after changing project configuration. Read the package
  guide for each target and the matching `.agents/guidelines/` files. Claude's
  imports and generated rules have no separate loading step in Codex.
- Review project hooks in the Codex CLI with `/hooks`. Trust is local and must
  be renewed for changed definitions. The shared scripts need `jq` and the
  Codex patch adapter needs Python 3.9+. Hook definitions live in
  `.codex/hooks.json`, `.claude/settings.json` and `.cursor/hooks.json`.
- When hooks are skipped, read `brain/index.md`, enforce the root and GitHub
  rules directly and run `yarn lint:fix`. Shell writes bypass file hooks. After
  adding, moving or deleting brain notes, refresh the index from the root with
  `echo '{"tool_input":{"file_path":"brain/index.md"}}' | CLAUDE_PROJECT_DIR="$PWD" scripts/agent-hooks/auto-index-brain.sh`.
- Impeccable is installed separately. Use the root guide's setup and test
  server commands. Claude launch profiles and local permission grants stay local.

## Subagents

| Idea in a skill    | Claude Code                                             | Cursor                                                          | Codex                                            |
| ------------------ | ------------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------ |
| Spawn a subagent   | `Agent` tool                                            | `Task` tool                                                     | native subagent tool when available              |
| Read-only subagent | `subagent_type: "Explore"`, and say "do not edit files" | `readonly: true`                                                | request read-only work, use isolation if offered |
| General subagent   | `general-purpose`                                       | `generalPurpose`                                                | default                                          |
| Deep-mode delegate | `deep-agent` (`.claude/agents/deep-agent.md`)           | `generalPurpose` whose kickoff starts with the `worker.md` line | `deep-agent` or the brief below                  |
| Isolated checkout  | `isolation: "worktree"`                                 | `environment: "cloud"` or a worktree                            | `git worktree add`                               |
| Loop or wake-up    | `/loop`, or a scheduled wake where the app offers one   | `/loop`                                                         | poll within the task, schedule only on request   |
| PR status events   | the app's PR subscription, else `gh api`                | `gh`                                                            | `gh`                                             |
| Todo list          | `TodoWrite`                                             | the todo tool                                                   | plan tool or a list in the reply                 |

In Codex use the named roles in `.codex/agents/` when available. If the
spawn tool has no role selector, give a fresh delegate the corresponding
TOML file to read and follow. For `comment-sicko` request findings only and
apply accepted deletions in the parent. Named roles inherit permissions.
A brief alone cannot enforce read-only access or isolate a checkout.
If delegation is unavailable, report any unmet independent-review requirement.
Use the client's question tool or ask directly for `AskUserQuestion`.

Every deep-mode delegate's kickoff starts with
`Read <repo>/.agents/skills/deep-mode/worker.md before anything else.`

## Model roles

In Codex inherit the parent model unless the task specifies an available
alternative. For panels use distinct available models and identify missing
seats. Report a single-provider run as such. The Claude model names below
apply only where offered. `$setup-models` can suggest a session mapping in
Codex. Noodle is a separate CLI and `.noodle.toml` still routes to Claude.

Pick the model by role, then the effort the job needs. Raise one step for the
hardest work and lower it for routine work. No role runs above `xhigh`.

| Role                                                        | Default                                                                              |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Code (feature, refactor, bug fix, perf, hillclimb)          | Opus, `xhigh`                                                                        |
| Judgment and prose                                          | Opus, `high`                                                                         |
| Trivial mechanical edits, verifiers, swarm workers          | Opus, `high` (Sonnet where cost matters)                                             |
| Dispatch, polling, packing results                          | the cheapest capable model                                                           |
| Review and design panels (arena, interrogate, how critique) | one seat each on Fable, Opus, and a non-Anthropic model where the harness offers one |

Fable runs outside a panel only when the operator names it, or after two Opus
runs of the same brief failed their check. A personal override can live in
`~/.claude/rules/models.md` (Claude Code) or a user rule (Cursor); the
`setup-models` skill writes it. Never put model lines in `AGENTS.md`.

## Transcripts

| Harness     | This workspace's transcripts                                                  |
| ----------- | ----------------------------------------------------------------------------- |
| Claude Code | `~/.claude/projects/<repo path with every / and . as ->/*.jsonl`              |
| Cursor      | `~/.cursor/projects/<repo path without leading /, / as ->/agent-transcripts/` |
| Codex       | project-scoped chat tools, or a user-provided export                          |

The `ruminate` extractor accepts Claude Code JSONL only. For Codex history,
use the client's project filter and read only relevant messages. Avoid
searching a global sessions directory. If unavailable, use the ledger and
report the history gap.

Read only this workspace's records. Transcripts can hold real financial data:
quote patterns, never amounts, payees, accounts or credentials.
