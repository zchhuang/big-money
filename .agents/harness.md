# Harness notes for ported skills

The skills ported from Lauren Tan's pstack, brainmaxxing and noodle use a few
harness-specific ideas. This page maps them for each harness Big Money uses. When
a skill and this page disagree with `AGENTS.md`, `AGENTS.md` wins.

## Subagents

| Idea in a skill    | Claude Code                                             | Cursor                                                          | Codex                                    |
| ------------------ | ------------------------------------------------------- | --------------------------------------------------------------- | ---------------------------------------- |
| Spawn a subagent   | `Agent` tool                                            | `Task` tool                                                     | a second `codex` session or `codex exec` |
| Read-only subagent | `subagent_type: "Explore"`, and say "do not edit files" | `readonly: true`                                                | run with a read-only sandbox             |
| General subagent   | `general-purpose`                                       | `generalPurpose`                                                | default                                  |
| Deep-mode delegate | `deep-agent` (`.claude/agents/deep-agent.md`)           | `generalPurpose` whose kickoff starts with the `worker.md` line | same as Cursor                           |
| Isolated checkout  | `isolation: "worktree"`                                 | `environment: "cloud"` or a worktree                            | `git worktree add`                       |
| Loop or wake-up    | `/loop`, or a scheduled wake where the app offers one   | `/loop`                                                         | rerun on a schedule                      |
| PR status events   | the app's PR subscription, else `gh api`                | `gh`                                                            | `gh`                                     |
| Todo list          | `TodoWrite`                                             | the todo tool                                                   | a list kept in the reply                 |

Every delegate's kickoff starts with
`Read <repo>/.agents/skills/deep-mode/worker.md before anything else.`

## Model roles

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
| Codex       | `~/.codex/sessions/` (filter by working directory)                            |

Read only this workspace's folder. Transcripts can hold real financial data:
quote patterns, never amounts, payees, accounts or credentials.
