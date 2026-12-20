# AGENTS.md — Guide for AI Agents Working on Big Money

**Big Money** is a personal-finance fork of
[Actual Budget](https://github.com/actualbudget/actual) (based on `v26.11.0`):
Actual's budgeting engine, storage, and sync, plus bank connectors, a canonical
financial data model, categorization review, recurring-activity discovery, and
its own visual identity and version line, from 1.10.0. A Yarn 4 monorepo.

This file holds only what applies everywhere; keep it under 200 lines. Package
rules go in that package's own `AGENTS.md`, which loads when you work there, new
procedures in a skill, and product or architecture detail in `docs/big-money/`.

## Where to Look

| Working on                                           | Read                                                                           |
| ---------------------------------------------------- | ------------------------------------------------------------------------------ |
| Planning a feature or a Big Money workstream         | [docs/big-money/ROADMAP.md](docs/big-money/ROADMAP.md)                         |
| Architecture, storage ownership, shared contracts    | [docs/big-money/ARCHITECTURE_LEDGER.md](docs/big-money/ARCHITECTURE_LEDGER.md) |
| What previous agents changed and verified            | [docs/big-money/agent-ledger/](docs/big-money/agent-ledger/README.md)          |
| Plaid setup, flows, and limitations                  | [docs/big-money/PLAID.md](docs/big-money/PLAID.md)                             |
| Canonical financial model and ledger projection      | [docs/big-money/FINANCIAL_DATA.md](docs/big-money/FINANCIAL_DATA.md)           |
| Versions, bumping, and cutting a release             | [docs/big-money/RELEASES.md](docs/big-money/RELEASES.md)                       |
| The owner's real server: updates, undo, test server  | [docs/big-money/SERVER.md](docs/big-money/SERVER.md)                           |
| "X isn't working" in the app: read the log first     | [docs/big-money/LOGS.md](docs/big-money/LOGS.md)                               |
| `actual categorize`; any AI model (`INFERENCE.md`)   | [docs/big-money/CATEGORIZATION.md](docs/big-money/CATEGORIZATION.md)           |
| Any UI design, restyle, or review                    | [PRODUCT.md](PRODUCT.md), [DESIGN.md](DESIGN.md)                               |
| Sync server, Plaid module, financial module          | [packages/sync-server/AGENTS.md](packages/sync-server/AGENTS.md)               |
| CLI and categorization commands                      | [packages/cli/AGENTS.md](packages/cli/AGENTS.md)                               |
| React UI, i18n, e2e tests                            | [packages/desktop-client/AGENTS.md](packages/desktop-client/AGENTS.md)         |
| Core budget logic and platform exports               | [packages/loot-core/AGENTS.md](packages/loot-core/AGENTS.md)                   |
| Commits and pull requests                            | [.github/agents/pr-and-commit-rules.md](.github/agents/pr-and-commit-rules.md) |
| Reviewing code                                       | [CODE_REVIEW_GUIDELINES.md](CODE_REVIEW_GUIDELINES.md)                         |
| Writing or changing tests                            | [.agents/guidelines/testing.md](.agents/guidelines/testing.md)                 |
| Rules a reviewer enforces, and noise to drop         | [.agents/review/](.agents/review/rules.md)                                     |
| Plans, delegation briefs, scheduled routines         | [.agents/templates/](.agents/templates/plan.md)                                |
| Principles, durable lessons, gotchas                 | [brain/principles.md](brain/principles.md), `brain` skill                      |
| Rigorous or unattended work; subagents and models    | `/deep-mode` skill, [.agents/harness.md](.agents/harness.md)                   |
| Build, test, lint, or import failures; test commands | `troubleshooting-actual-dev` skill                                             |

## Big Money Fork Workstreams

Before planning features, changing shared data models, or implementing a Big
Money workstream, read the roadmap for scope, dependencies, milestones, and
completion criteria. Treat roadmap items as planned until their acceptance
criteria have recorded evidence.

Before changing architecture, storage ownership, shared contracts, or
integration boundaries, read the architecture ledger. Record changed decisions
and implementation evidence there in the same task.

## Agent Change Ledger

Read the latest and relevant entries in
[agent-ledger/](docs/big-money/agent-ledger/README.md) first. After changes or a
review, add one new file there, `YYYY-MM-DD-<slug>.md`, in the README's format,
in the task commit, with no credentials or personal data. Never edit another
task's entry or append to the frozen `AGENT_LEDGER.md` archive. Lessons that
should outlive the task go in `brain/` instead (`reflect` skill).

## Big Money Design Direction

Big Money has its own visual identity, decided on 2026-11-14: **"Night Shift"
with the "Bullion" palette** — dark by default, Figtree for text and figures, one
gold signal color, plus a warmer, dimmer **Late** mode. The theme and navigation
are implemented; DESIGN.md section 0 lists what is not.

Before designing, restyling, or reviewing any UI:

1. Read [PRODUCT.md](PRODUCT.md) (who it is for, personality, anti-references)
   and [DESIGN.md](DESIGN.md) (tokens for both modes, typography, components,
   rules, and what is still undecided).
2. Use the impeccable skill (`/impeccable`). Its payload is not committed; if
   your harness's `skills/impeccable/` directory is missing, run
   `npx impeccable install` (update with `npx impeccable update`).
3. Aim new and redesigned screens at DESIGN.md. Do not extend Actual's purple,
   navy sidebar, or light-first look into redesigned surfaces.
4. Keep colors on the `theme.*` semantic tokens. Never hardcode the DESIGN.md
   hexes in components.
5. Ask the user before deciding anything DESIGN.md lists as undecided (a light
   theme, warning and link colors). Late mode is manual only, from Settings.

When a design decision changes, update `DESIGN.md` in the same change.
`DESIGN.json` is a generated sidecar; regenerate it locally with
`$impeccable document`. The mockups behind the decision are archived in
[design/rebrand-explorations/](design/rebrand-explorations/README.md). The
rejected directions there are not options to revive without the user.

## Commands

**Always run yarn from the repository root**, never from a child workspace. Use
`yarn workspace <workspace-name> run <command>` for one package.

```bash
yarn typecheck          # run before committing
yarn lint:fix           # oxlint + oxfmt, with auto-fix
yarn test               # all packages via lage; runs once and exits
yarn start              # web app only (3001); no server, so an error screen
yarn start:test-server  # sync server + web app on localhost:5007, throwaway data
yarn start:desktop      # Electron app
```

Requires Node.js >=22 and Yarn ^4.9.1. If `yarn` is not on PATH, use
`node .yarn/releases/yarn-4.17.1.cjs <command>`. Demo data and tests go on the
test server; open `/dev/demo`. 5006 is the owner's real server; never use it.

## Definition of Done

A change is done when each of these is true and shown by output produced after
the last change that could affect it. The `verify-done` skill is the procedure.

1. `yarn typecheck` and `yarn lint:fix` are clean.
2. The tests for the changed code pass, and new behavior has a test that fails
   without it.
3. User-visible behavior was exercised, not only compiled.
4. Any doc the change made false was updated: a package guide, a contract doc in
   `docs/big-money/`, a guideline, this file.
5. The final message gives each claim a status: `verified` (with the command),
   `unverified` (with the reason), or `awaiting results` (with what it waits on).

## Architecture & Package Structure

| Package (`packages/`)  | Workspace name            | What it is                                                     |
| ---------------------- | ------------------------- | -------------------------------------------------------------- |
| `loot-core`            | `@actual-app/core`        | Platform-agnostic budget logic, database, calculations         |
| `desktop-client`       | `@actual-app/web`         | React UI for web and desktop; Playwright e2e tests             |
| `desktop-electron`     | `desktop-electron`        | Electron wrapper                                               |
| `sync-server`          | `@actual-app/sync-server` | Express sync server; Big Money Plaid and financial modules     |
| `cli`                  | `@actual-app/cli`         | `actual` command-line tool; Big Money categorization review    |
| `api`                  | `@actual-app/api`         | Public Node.js API                                             |
| `component-library`    | `@actual-app/components`  | Shared React components, theme tokens, icons                   |
| `crdt`                 | `@actual-app/crdt`        | CRDT sync implementation                                       |
| `plugins-service`      | `plugins-service`         | Plugin service worker                                          |
| `eslint-plugin-actual` | —                         | Custom lint rules (`actual/*`), configured in `.oxlintrc.json` |
| `docs`                 | `docs`                    | Docusaurus site; use the `writing-actual-docs` skill           |

Do not edit build output (`packages/*/{dist,lib-dist,build}/`, `.lage/`) or the
generated icons in `packages/component-library/src/icons/`.

## Code Conventions

- TypeScript everywhere. New files must be type-strict: never add
  `// @ts-strict-ignore` to a new file (existing files are grandfathered).
- Look for an existing type before adding one. Prefer `satisfies` over
  assertions (`as`, `!`).
- Functional, declarative code; avoid classes. Use the `function` keyword for
  pure functions.
- Descriptive names with auxiliary verbs (`isLoaded`, `hasError`).
- Create each new component in its own file.
- Minimize mocks in tests; prefer real implementations.
- User-facing changes need a release note in `upcoming-release-notes/` (use the
  `writing-release-notes` skill). Every deploy is a release: `yarn
  version:bump` moves the notes into `CHANGELOG.md` (RELEASES.md).

### Module Responsibilities

For new modules and substantial changes, separate responsibilities within each
feature rather than collecting unrelated features in global layer files:

| File or layer                  | Owns                                                                                          |
| ------------------------------ | --------------------------------------------------------------------------------------------- |
| `models.ts`                    | Data types and contracts; no persistence, transport, or orchestration                         |
| `schema.ts` / migrations       | Database structure and version changes                                                        |
| `repository.ts`                | Scoped SQL/storage access, encryption, and atomic persistence primitives                      |
| `service.ts`                   | Business validation, state transitions, and orchestration; chooses the atomic operation scope |
| `projection.ts`                | Pure transformations into ledger/read models when conversion is substantial                   |
| `router.ts` / API              | Authentication/authorization, transport validation, service calls, and HTTP responses         |
| Provider adapter/client        | Provider-specific normalization and external requests                                         |
| `index.ts` / composition entry | Small public interface and dependency assembly                                                |

Dependency flow is transport → service → repository; models and pure calculations
remain usable without HTTP or storage. Services receive their storage/provider
dependencies. Keep financial rules out of routers and repositories, and keep SQL,
network calls, and side effects out of pure projections. Preserve authorization
and transaction atomicity when moving logic between files.

Split by responsibility, not file size. Small modules need only the layers they
use; add an HTTP router when there is an actual endpoint to expose. Keep integration
tests with real storage, and test business calculations/projections directly where
useful. Review changes against these responsibilities before publishing; see
[CODE_REVIEW_GUIDELINES.md](CODE_REVIEW_GUIDELINES.md).

## Commits and Pull Requests

`[AI]` on commits and PR titles; the PR description is the audit log; no GitHub
issues; 🤖 on GitHub posts. See the PR and commit rules and that skill.

## Agent Hooks and Skills

- Hooks: wired in `.claude/settings.json`, `.codex/config.toml`,
  `.cursor/hooks.json`; scripts in `scripts/agent-hooks/` need `jq`. They format
  edits and block the violations above; on a failed format, run `yarn lint:fix`.
- Skills live in `.agents/skills/`; `.claude/skills/` holds generated symlinks.
  After adding one, run `python3 scripts/agent_files.py sync --harness claude`.
  `python3 scripts/agent_files.py check` validates these files; CI runs both.
- Typed-only skills (`/review-diff`, `/tidy-diff`, `/teach-rule`, …) are started
  by the user: name the one that fits instead of running it unasked, except that
  `/deep-mode` runs the ones its steps name. The writer of a change doesn't review it.
- Path-scoped rules live in `.agents/guidelines/`; `sync` renders them into
  `.claude/rules/`. Read every guideline whose `paths` match the files in play.
- Each package guide is an `AGENTS.md` with a one-line `CLAUDE.md` beside it
  that imports it (`@AGENTS.md`). Add both when a package needs its own guide.
