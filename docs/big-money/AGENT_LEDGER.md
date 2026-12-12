# Agent Change Ledger

Project memory for completed agent work and consequential decisions. This records
software/project changes; financial transactions belong in the application.
Read the latest entries and entries relevant to an assigned workstream before
implementation. [ROADMAP.md](ROADMAP.md) defines scope and milestones; this ledger
records what actually changed and how it was checked.

## How to Maintain This Ledger

Append one dated entry for each completed task, including review-only tasks that
produce findings or decisions. Record:

- Workstream/task and branch; known implementation/review commit references.
- Changes and the reason for consequential decisions.
- Checks actually performed and their results, including skipped/blocked checks.
- Remaining work, limitations, blockers, and useful handoff paths.

Keep entries concise and factual. Distinguish plans from completed work. Preserve
past entries; make corrections in a new entry. Include this update in the task's
commit. The commit containing an entry is available through `git log --follow -- docs/big-money/AGENT_LEDGER.md`;
there is no need to amend an entry to insert its own commit hash after publishing.
Keep credentials, personal financial data, email contents, and private session
information out of this file. Link implementation/docs rather than duplicating them.

## History

The initial historical entries below were backfilled on 2026-11-12 from Git history
and completed-task reports. Their checks are historical results, not new reruns.

### 2026-11-12 — Plaid Infrastructure Baseline (Backfill)

- **Workstream/branch:** W1/W2 foundation, `main`; implementation `e0a19afb2`.
- **Changes:** opt-in local Plaid module, encrypted credentials/provider records,
  Link lifecycle, account/transaction/investment/liability retrieval, verified
  webhook intake, local setup script and configuration. See [PLAID.md](PLAID.md).
- **Decision:** personal use first; retain full provider schemas separately from
  Actual's ledger. Optional products and inference must not become prerequisites.
- **Reported checks:** 786 sync-server tests (including 21 Plaid tests), repository
  typecheck, lint/formatting, production build, local health/auth smoke checks.
- **Remaining:** live Plaid Sandbox/Production validation with user credentials,
  ledger projection, automatic refresh workers, connection UI, additional product
  consent flows. Local tests do not establish real institution coverage.

### 2026-11-12 — Workstream Roadmap (Backfill)

- **Workstream/branch:** project planning, `main`; implementation `1642f57f0`.
- **Changes:** [ROADMAP.md](ROADMAP.md) defines nine workstreams, milestones,
  dependencies, completion criteria, and delivery gates; `AGENTS.md` points to it.
- **Decisions:** Venmo should prefer Gmail ingestion, with scheduled authenticated
  scraping investigated as a supplement; local AI remains optional; additional
  users come after the personal-use core.
- **Reported checks:** Markdown formatting, repository typecheck, commit hooks,
  and remote commit verification.
- **Remaining:** roadmap milestones are plans; completing a document does not
  complete the described features or establish external connector coverage.

### 2026-11-12 — W4 Discovery and Review First Slice (Backfill)

- **Workstream/branch:** W4, `codex/w4-recurring-discovery`; implementation `dcc8dadfe`.
- **Changes:** quarterly/annual candidates, per-account/payee/direction matching,
  visible evidence counts/dates, persistent dismissal/restore, and schedule-creation
  error handling. The user chose discovery/review before a subscription dashboard.
- **Reported checks:** 68 schedule/ledger tests, browser dismiss/restore/create
  workflow, rebuilt desktop/narrow-window inspection, typecheck, lint, and build.
- **Remaining:** subscription classification, variable bills beyond the existing
  amount tolerance, renewal/price alerts, totals, and W2 cross-source reconciliation.
  The subsequent review below found correctness gaps despite these passing checks.

### 2026-11-12 — W4 Review Fixes and Agent Memory

- **Workstream/branch:** W4 and project guidance, `codex/w4-recurring-discovery`;
  reviewed base `1642f57f0`, initial W4 commit `dcc8dadfe`.
- **Review:** standards axis found no actionable violations; spec axis found
  monthly charges could be suggested as quarterly, and quarterly month-end rules
  could skip short months.
- **Changes:** reject long-period subsets when matching charges occur between
  expected dates; derive evidence dates from the actual recurrence engine and use
  month-end quarterly patterns. Added regressions for monthly/quarterly ambiguity,
  short months, and leap-year annual evidence. Added this ledger and general
  `AGENTS.md` guidance to maintain it after future tasks. Tightened the existing
  recurrence helper return type so strict callers receive valid rule arrays.
- **Validation:** 72 schedule/ledger tests passed; both original spec findings were
  re-reviewed and the reviewer found no introduced blocker. The browser
  dismiss/restore/create workflow, production build, full typecheck, and scoped
  type-aware lint passed.
- **Handoff:** continue W4 from its remaining roadmap milestones; unrelated
  workstreams and `main` remain untouched by this task branch.

### 2026-11-12 — W4 Publication Review

- **Workstream/branch:** W4, `codex/w4-recurring-discovery`; implementation and
  prior fixes through `c2d3c3ec3`, publishing against `origin/main`.
- **Architecture:** recurrence matching stays in core schedule helpers; the
  schedule service reads ledger history and produces candidates. The review UI
  consumes candidate evidence and existing schedule-creation APIs. Dismissals use
  synced budget preferences; this slice adds no database schema or provider API.
- **Agent guidance:** checked `AGENTS.md` and roadmap pointers; the ledger guidance
  remains accurate. This entry records module ownership and storage for handoff.
- **Validation:** prior implementation checks passed (72 tests, browser workflow,
  production build, typecheck, lint). Exact-head CLI review and remote PR checks
  are publication gates; their results are reported with the final PR outcome.
- **Remaining:** the unimplemented W4 milestones above remain deferred. Publishing
  this slice does not establish subscription classification or provider coverage.

### 2026-11-12 — W4 Exact-Head Review Corrections

- **Workstream/branch:** W4 publication, `codex/w4-recurring-discovery`.
- **Review findings:** long-period discovery used only the newest merchant
  transaction as an anchor; automatic refetches replaced candidate IDs during
  review and could break selection or partial-creation retries.
- **Changes:** evaluate historical anchors so unrelated newer purchases do not
  hide recurring activity; hold the discovery snapshot stable until the modal
  closes or the user explicitly retries. Added annual-plus-one-off regression.
- **Architecture:** existing core matching, schedule service, and UI ownership
  remain unchanged; no storage or integration contract changes.
- **Validation:** 73 schedule tests, full typecheck, scoped lint, production
  build, and rebuilt browser workflow passed; rendered review screen inspected.
  CLI re-review of the resulting head remains the final publication gate.
- **Handoff:** the PR stayed open while these findings were resolved; remaining
  W4 milestone scope is unchanged.

### 2026-11-12 — Current Cadence Tie-Breaking

- **Workstream/branch:** W4, `codex/w4-recurring-discovery`.
- **Review/change:** historical anchors exposed an equal-score tie between old
  quarterly and current monthly billing. Discovery now prefers newer evidence
  when scores tie, with a real-ledger cadence-transition regression.
- **Architecture:** ranking remains in the existing discovery service; no new
  persistence or interface contracts.
- **Validation:** 74 schedule tests, full typecheck, and scoped lint passed.
  Exact-head CLI re-review remains the final gate before merging the PR.

### 2026-11-12 — Bounded Historical Matching

- **Workstream/branch:** W4, `codex/w4-recurring-discovery`.
- **Review/change:** indexed merchant transactions by date, deduplicated identical
  date/amount anchors, and bounded intervening-charge checks to each cadence's
  date range. Evidence matching reads five date buckets per occurrence instead
  of repeatedly parsing and scanning the full merchant history.
- **Architecture:** transient in-memory index inside core discovery; persisted
  models and service/UI boundaries are unchanged.
- **Validation:** 74 tests, full typecheck, and scoped lint passed. Exact-head
  CLI review remains the final publication gate; no new feature scope.

### 2026-11-12 — Current Evidence Before Precision

- **Workstream/branch:** W4, `codex/w4-recurring-discovery`.
- **Review/change:** a follow-up identified that date-shifted current billing can
  score below exact historical billing. Rank evidence recency first, then date
  precision, and cover both exact and shifted monthly transitions in ledger tests.
- **Architecture:** discovery-service ranking only; existing storage and module
  ownership remain accurate.
- **Validation:** 75 schedule tests, full typecheck, and scoped lint passed.
  Exact-head re-review remains the final publication gate.

### 2026-11-12 — Anchor Amount Consistency

- **Workstream/branch:** W4, `codex/w4-recurring-discovery`.
- **Review/change:** same-day purchases of a different amount could emit another
  series using the wrong intervening-charge threshold. Match each anchor's own
  transaction in the final evidence window; other transactions receive their own
  anchors and amount checks. Added monthly-plus-same-day-purchase regression.
- **Architecture:** core discovery correction; no storage or interface changes.
- **Validation:** 76 schedule tests, full typecheck, and scoped lint passed.
  Exact-head CLI review remains the final gate.

### 2026-11-13 — W2 Publication Integration and Validation

- **Workstream/branch:** W2, `codex/w2-financial-data`; implementation
  `dde7015ed`, separation `80aabb531`, architecture ledger `8a2b95b7c`.
- **Changes/decisions:** integrated current main (`43764d978`) while preserving
  connector, categorization, and recurring-discovery work. Retained both agent
  ledger pointers and removed duplicate Plaid package-import keys introduced by
  the merge. Reconciled the architecture ledger with the implemented CLI work.
- **Validation:** 812 sync-server tests passed across 68 files using a fresh
  temporary data directory; full typecheck, server build, and commit hooks passed.
  The first test invocation encountered stale test-database fixture IDs; the
  isolated rerun passed without modifying existing user or test data.
- **Remaining:** exact-head Codex review and PR checks gate publication. W2.1 is
  internal infrastructure; automatic ledger application and broader reconciliation
  remain planned as described in FINANCIAL_DATA.md and ROADMAP.md.

### 2026-11-13 — Know Thy Wealth Rebrand

- **Workstream/branch:** identity and W7 groundwork, `codex/big-money-rebrand`.
- **Changes/decisions:** adopted the user's chosen name, Know Thy Wealth; replaced
  visible app branding, onboarding, app icons, native display/install metadata,
  support/news endpoints, and current product context. Preserved upstream license
  attribution, package/protocol/config identifiers, mobile bundle IDs, and existing
  budget paths. `BRAND.md` records compatibility and asset-generation conventions.
- **Architecture:** presentation and packaging changes only; Plaid Link client names
  changed in existing service/adapter paths. No storage, financial rules, provider
  requests, authorization, or transaction boundaries changed. Integrated current main
  through `24471590a`, retaining other workstreams and their ledger entries.
- **Validation:** full typecheck and browser/server builds passed after integration;
  27 Plaid tests passed. Earlier web run passed 1,385 tests with one skipped. Scoped
  lint and rendered onboarding checks completed; native installers/signing not built.
- **Remaining:** broader visual redesign and planned financial features remain
  separate workstreams; this change establishes the identity and reusable assets.

### 2026-11-14 — Reconcile Fresh Design Direction and Naming

- **Scope/branch:** W7 design documentation, `codex/big-money-rebrand`.
- **Changes/decisions:** imported the user's latest uncommitted design iteration
  from the main checkout, renamed product references and the proposed wordmark to
  Know Thy Wealth, and retained Night Shift/Bullion Normal and Late as the target.
  Archived exploration artboards and updated agent, brand, product, and roadmap
  context. Source checkout and unrelated hook changes remain untouched.
- **Validation:** documentation formatting, naming/link checks, full typecheck,
  and commit hooks; no app code or rendered UI changed in this task.
- **References/remaining:** builds on rebrand `06a205a71`; implementing the target,
  deciding Late activation/light/warning/link colors, and W7 workflows remain open.

### 2026-11-14 — Night Shift Restyle and Mobile Review

- **Scope/branch:** W7 presentation foundation, `codex/big-money-rebrand`, following
  design direction `11476b744` and rebrand `06a205a71`.
- **Changes/decisions:** implemented carbon/bullion Normal and warmer Late modes,
  IBM Plex Sans/Mono, flat semantic surfaces, new wordmark and generated icons,
  desktop navigation/account drawer and mobile More navigation. Late is a manual
  Settings choice. Preserved stored theme IDs, custom themes, data colors,
  compatibility identifiers, and existing authorization/storage boundaries.
- **Mobile:** corrected budget and report headers, report editors and options,
  calendar/Sankey scrolling, tags/payees, admin layouts, and touch targets.
  Signed transaction displays retain existing editable amount formats.
- **Validation:** full typecheck, browser/server builds, translation generation,
  1,391 web tests (one skipped), 29 component tests, scoped lint with no errors,
  formatting, and rendered desktop/tablet/phone checks. Independent review resolved
  all seven interface findings; documentation refresh remains pending the required
  user choice. See [review evidence](../../design/night-shift-review/README.md).
- **Architecture:** presentation/navigation and a pure display formatter; the only
  core preference change defaults new themes to Normal. No financial calculations,
  storage ownership, provider requests, or transaction boundaries changed.
- **Remaining:** apply the prepared DESIGN.md refresh and generate its sidecar
  after the pending refresh/merge/overwrite choice. Live provider/authentication
  flows and native installers were not tested; planned W7 workflows remain open.

### 2026-11-14 — Night Shift Asset Provenance Audit

- **Scope/branch:** W7 completion audit, `codex/big-money-rebrand`, following
  restyle `9a4417ea2`.
- **Changes:** embedded origin metadata in 55 web/native PNG assets and review
  captures. Generated icons point to the authored SVG and generator; screenshots
  identify synthetic browser fixtures; preserved upstream assets record their
  original Git blobs.
- **Validation:** all 55 assets retain identical decoded pixels, dimensions, and
  channel counts. The provenance scan reports zero missing origins. Typecheck,
  formatting, and commit hooks passed; no rendered or runtime code changed.
- **Remaining:** the DESIGN.md refresh and sidecar still await the required
  refresh/merge/overwrite choice; the published UI findings remain resolved.

### 2026-11-14 — Night Shift Documentation and Review Completion

- **Scope/branch:** W7 presentation documentation, `codex/big-money-rebrand`,
  following restyle `9a4417ea2` and provenance audit `16575bcc0`.
- **Changes/decisions:** applied the user's approved DESIGN.md refresh, retaining
  Night Shift/Bullion and recording source-backed tokens, manual Late selection,
  theme compatibility, signed nonzero transaction displays, and 44px phone
  overrides. Generated `.impeccable/design.json` with ten component specimens.
  Updated W7.1 progress and the review evidence; Source Health, Review Queue,
  and future W7.2 workflows remain planned.
- **Validation:** full typecheck passed with cached workspace targets; server
  build, documentation formatting, YAML/JSON parsing, canonical section order,
  token/component/source references, CSS snippet parsing, narrative parity,
  local links, and whitespace checks passed. No runtime or pixel changes; the
  published restyle's browser tests and rendered evidence remain applicable.
- **Review:** the same independent reviewer scored documentation finding 4
  resolved and returned `ship`; all eight scored findings are resolved within
  the recorded review scope. See [review evidence](../../design/night-shift-review/README.md).
- **Remaining:** no restyle documentation gate remains. Live provider flows,
  authenticated multi-user administration, native installers, and Docker visual
  regression snapshots remain unassessed. The inherited toggle thumb position
  animation was not promoted into the documented motion rules or changed here.

### 2026-12-06 — Agent Documentation Restructure

- **Workstream/branch:** repository agent guidance, `main` working tree
  (uncommitted at time of writing).
- **Changes/decisions:** fast-forwarded local main to `24471590a`. Moved the six
  Big Money reference docs (roadmap, both ledgers, Plaid, financial data,
  categorization) from the repository root into `docs/big-money/` and updated
  every cross-link. Reduced root `AGENTS.md` from 687 to 180 lines: it now holds
  repo-wide rules and an index. Added on-demand package guides (`AGENTS.md` plus a
  one-line `CLAUDE.md` import) for sync-server, cli, desktop-client, and
  loot-core. Moved troubleshooting, test, and build reference into the
  `troubleshooting-actual-dev` skill with its `.agents/skills/` symlink. Follows
  Anthropic's Claude Code memory guidance: under 200 lines per instruction file,
  nested files for package rules, skills for procedures. `PRODUCT.md` and
  `DESIGN.md` stay at the root for the impeccable skill.
- **Validation:** scripted check of relative links and heading anchors across the
  changed docs found no broken targets; `oxfmt --check` passed on them. No code
  changed; tests, typecheck, and lint were not run.
- **Remaining:** changes are uncommitted alongside the existing W7 design-doc
  work. Whether agents should read this ledger before every task, or only for
  Big Money workstream tasks, is an open question for the user.

### 2026-12-06 — Agent Practices Kit, First Pass

- **Workstream/branch:** repository agent guidance, `main` working tree
  (uncommitted at time of writing).
- **Changes/decisions:** reviewed an external agent-practices kit and added the
  parts that fit without a policy decision: 14 skills (`verify-done`,
  `design-first`, `debug`, `test-first`, `receive-review`, `review-diff`,
  `tidy-diff`, `strict-review`, `security-pass`, `explain-diff`, `write-tests`,
  `teach-rule`, `write-skill`, `plan-review`) in `.claude/skills/` with
  `.agents/skills/` symlinks; `.agents/review/` rules; the testing guideline in
  `.agents/guidelines/`, symlinked into `.claude/rules/`; plan, delegation, and
  routine templates. Adapted to this repository: 🤖 reply prefix, colocated
  Vitest layout, hook locations. Added a Definition of Done to root `AGENTS.md`
  and ignored `notes/`. Corrected the loot-core guide's source layout.
- **Held back, pending the user:** the guard hook and settings, the
  `agent_files.py` checker and its CI workflow, the PR skills (`commit`,
  `open-pr`, `split-pr`, `shepherd-pr`, `ready-check`), `add-docs` with the
  `CONTEXT.md` standard, the eval tool, and four generic guidelines. Each
  conflicts with an existing rule or layout here.
- **Validation:** the kit's three test suites passed (117 tests, Python 3.9.6).
  Its checker, run read-only against this repository, reports only the
  untracked third-party impeccable skill. No broken links or symlinks; formatter
  clean. No skill has been exercised in a live task.

### 2026-12-06 — Skills Layout and Instruction-File Checker

- **Workstream/branch:** repository agent guidance, `main` working tree
  (uncommitted at time of writing).
- **Changes/decisions:** the user chose the kit's layout. Skills now live in
  `.agents/skills/` (the five upstream Actual skills moved there too) and
  `.claude/skills/` holds generated symlinks. Added `scripts/agent_files.py` with
  its tests and an `Agent files` CI workflow running `check`, `sync --check`, and
  the tests. Two changes to the kit's tool: skill folders that git ignores (the
  locally installed impeccable payload) are skipped, and rendered rules use the
  quote style the repository formatter keeps, so generated files do not drift
  after the pre-commit format. `.claude/rules/testing.md` is now generated.
  Added an empty `evals/` with a README reserving it for local-model evals.
- **Validation:** 42 checker tests pass; each tool change was broken on purpose
  and a test failed. `check` reports ok, `sync --check` reports in sync, and
  `oxfmt --check .` is clean. The workflow has not run on GitHub.
- **Remaining:** the guard hook, PR skills, `add-docs`, and four generic
  guidelines are still held back. Upstream merges that touch the moved Actual
  skills will need the paths reconciled.

### 2026-12-06 — W2 Slice 1: Source Adapter Interface and Plaid Adapter

- **Workstream/branch:** W2.1, `w2-source-adapters`.
- **Changes/decisions:** the user decided W2's open questions: sources plug in
  through one adapter interface; pending transactions will appear, marked with a
  dedicated pending marker, with totals with and without pending; imports start
  from a chosen date per account; transfer matching is exact only; USD only; the
  ledger coordinator runs in the app for now. This slice adds `SourceAdapter`,
  `SourceBatch` (with `coverage` full or partial), `runSourceIngestion`, and a
  service-level `ingestBatch` that runs one batch in one transaction, turns
  per-record data errors into savepoint-scoped rejections, never treats a
  rejected transaction as removed, and records a repeated observation as
  unchanged. Plaid normalization moved from `financial/plaid.ts` to
  `plaid/normalize.ts`, and `plaidTransaction` was removed. `plaid/source.ts`
  is the Plaid adapter (stored records, Item revision as version). The Plaid
  service runs ingestion for the affected Item after account refresh,
  transaction sync, and Link completion; the router is unchanged apart from
  wiring.
- **Review:** an independent correctness review and a structural review ran in
  fresh contexts before commit. Both found that a rejected record in a full
  batch was recorded as removed; the correctness review also found that one
  refused record stopped ingestion for the whole budget. Both were reproduced as
  failing tests before the fix. The structural must-fixes (orchestration in the
  router, Plaid code in `financial/`) and the should-fixes were applied.
- **Validation:** `yarn typecheck` and `yarn lint:fix` clean. Sync-server suite:
  70 files, 836 tests passed. Four deliberate breaks (rejected not held, no
  per-record savepoint, no unchanged rule, Link completion without ingestion)
  each turned tests red. Not run against Plaid Sandbox: no `.env.plaid` on this
  machine.
- **Remaining:** slices 2 to 4 (financial API, account mapping with a start
  date, ledger coordinator with pending). Non-USD records are rejected and
  reported, not stored. Pending rows are still excluded by the projection until
  the coordinator slice. Each batch decrypts all of its source's known
  transactions to decide removals; fine at personal scale, revisit if an Item
  holds years of history. No release note: nothing here is visible in the app.

### 2026-12-06 — W2 Slice 1: Pre-Merge Review Fixes

- **Scope:** branch `w2-source-adapters` (PR #6), after a second pair of
  adversarial reviews (correctness and strict structural) in fresh contexts.
- **Fixed:** the Plaid adapter classified financial data errors with its own
  prefix check, so `invalid-financial-*` errors became `normalization-failed`;
  it now reuses `isFinancialDataError`. A stored record whose payload failed its
  check was rejected under `unknown`, so a full batch would have marked that
  transaction removed; the store's snapshot now carries each record's stored ID
  and rejections use it. A batch with an invalid version or receipt time now
  fails whole before writing, instead of committing its accounts and rejecting
  every transaction. The unused `currencies` parameter of `createPlaidSource`
  was removed. Each fix has a test that failed before it.
- **Declined, with reasons:** narrowing `read()` to one batch and dropping
  partial coverage (the interface is meant for further sources, and partial
  coverage is the shape a file import needs); extracting a pure
  `classifyObservation` (worth doing, but a refactor of the densest function is
  better as its own change than as a pre-merge fix); not re-ingesting on a
  repeated Link completion (the run is idempotent and doubles as a retry). The
  `ingest()` behavior, the full-coverage cost, and the repeat-completion run are
  now documented in FINANCIAL_DATA.md and PLAID.md.
- **Validation:** see the commit; typecheck, lint, and the sync-server suite
  were run after the last change.
- **Remaining:** the `classifyObservation` extraction; a posted record sorted
  before its pending record in one new snapshot creates two rows until the next
  sync (rare, because Plaid removes the pending record in the same sync).

### 2026-12-06 — W2 Slice 2: Financial API and Import Start Date

- **Workstream/branch:** W2.1, `w2-financial-api`, stacked on
  `w2-source-adapters` (PR #6).
- **Changes/decisions:** financial accounts now carry an import start date,
  added by a new migration (the original financial migration is unchanged).
  `mapAccount` takes the start date; mapping again to the same Actual account
  changes only the date. The ledger plan excludes earlier transactions as
  `before-import-start`. New authenticated `/financial` router with
  `POST /accounts` and `POST /accounts/:id/map`, available only when Plaid is
  configured because it reuses the Plaid encryption key. The file-access check
  moved from the Plaid router into a shared `requireActiveFileMiddleware`.
  loot-core gains `financial-accounts-get` and `financial-account-map` handlers
  (the routes' caller), which refuse a missing or closed Actual account before
  calling the server. Plan and acknowledgement routes are left for the
  coordinator slice, so no route ships without a caller.
- **Validation:** `yarn typecheck` and `yarn lint:fix` clean. Sync-server: 71
  files, 846 tests passed (two consecutive runs). loot-core: node and web
  suites passed (96 files, 1,376 tests node). Four deliberate breaks (start
  date ignored, no file-access check, remap allowed, closed account allowed)
  each turned a test red.
- **Remaining:** the mapping screen (slice 3) and the ledger coordinator
  (slice 4). Locally, a stale `node_modules/.vitest-cache` hid the new migration
  from the test database; the troubleshooting skill now says to clear it.

### 2026-12-06 — W2 Slice 2: Pre-Merge Review Fixes

- **Scope:** branch `w2-financial-api` (PR #8), after a correctness review and a
  strict structural review in fresh contexts, plus the slice 1 fixes merged in.
- **Fixed:** mapping a second financial account to an Actual account already in
  use hit the `UNIQUE(file_id, actual_account_id)` constraint and answered 500;
  it now answers 409 `financial-actual-account-already-mapped` and changes
  nothing. A store that cannot be opened (an unreadable key) answered 500; it
  now answers 503 `financial-invalid-configuration`. The account wire shape is
  defined once, as loot-core's `FinancialAccountEntity`, and the sync server's
  `FinancialAccount` and `AccountDefinition` derive from it. Each fix has a test
  that failed before it.
- **Declined, with reasons:** a shared router helper for the Plaid and financial
  routers (two routers do not yet justify one; revisit with a third); moving
  store composition out of `app.ts` (it is the composition root, and the status
  mismatch the reviewer raised is fixed in the router).
- **Validation:** typecheck, lint, the sync-server suite, and the loot-core
  financial tests were run after the merge.

### 2026-12-06 — W2 Slice 4, Pending Marker and Sync Decision

- **Workstream/branch:** W2 slice 4 (ledger coordinator), steps 2 and 3;
  `worktree-w2-slice4-coordinator`.
- **Changes/decisions:** exposed the existing, previously unused
  `transactions.pending` column in the loot-core query schema and transaction
  types as the bank-pending marker (no migration; recorded as L005). Added
  `packages/loot-core/src/server/financial-sync/` with the coordinator models and
  `decideSync`, a pure function that turns a ledger plan plus budget rows into
  adds, bank-field updates, deletions, acknowledgements, and held rows. Rules
  follow the user decisions of 2026-12-06: bank owns amount, date, pending;
  user owns category, payee, notes; reconciled rows are never changed; deleted
  rows stay deleted; an acknowledged row missing locally is held, not re-added.
  Updated snapshots in `sync.test.ts` and `transfer.test.ts` only to add
  `"pending": 0` to transaction rows.
- **Validation:** loot-core suite 1392 passed, 2 skipped; the 21 new tests cover
  the marker (default, round trip, independence from cleared, sync message,
  applying a remote message) and 16 decision cases. Removing the missing-row
  guard and the locked-deletion guard each failed its test. `yarn typecheck`
  and `yarn lint:fix` clean. Not exercised in the running app; nothing calls
  `decideSync` yet.
- **Remaining:** step 1 (server plan carries `pending`, accepts deletion
  acknowledgements) should land after slice 1; then the applier (step 4),
  server calls (step 5), and interface (step 6).

### 2026-12-06 — W2 Slice 4: Ledger Applier, Sync Handler, and Bank Sync

- **Workstream/branch:** W2 slice 4 (ledger coordinator), steps 1 and 4–7;
  `worktree-w2-slice4-coordinator`.
- **Changes/decisions:** the server plan now carries pending rows (marked, not
  excluded) and lists removals by imported ID until the app acknowledges them
  (`financial_transactions.removal_acknowledged`, additive migration). New
  `POST /financial/plan` and `POST /financial/acknowledge`; an acknowledgement
  that would map a transaction or row twice, or acknowledge a removal of a
  transaction that is not removed, is refused whole. The plan type is a shared
  contract (`loot-core/src/types/models/ledger-plan.ts`). `applyLedgerPlan`
  adds through `reconcileTransactions` (merging hand-entered rows, no
  reimport of deleted rows), then re-reads and writes bank-field updates and
  deletions through `batchUpdateTransactions`, then acknowledges. The
  `financial-sync` handler refreshes Plaid connections, reads the plan, applies
  it, announces the change so open lists refresh, and runs one sync at a time.
  Bank Sync appears on mapped accounts; pending rows show a clock; problems
  stay on screen until dismissed. Added `getJSON` to `server/post.ts` and
  `PLAID_SERVER` to the server config.
- **Validation:** loot-core 1420 passed, 2 skipped; sync-server 857 passed;
  desktop-client 1393 passed, 1 skipped (before the last fixes; rerun below).
  Mutations caught: acknowledging from pass 1, skipping split children,
  dropping the second pass, the concurrency guard, the refresh, per-item
  failure reporting, and the change announcement. End to end in Chromium
  against the built app and a local server with Plaid on and fixture bank data
  (no Sandbox keys were available): mapped an account, Bank Sync added three
  rows with the pending one marked; a second sync reported up to date; after a
  second bank batch it posted the pending charge in place at the new amount
  keeping the user's note, removed the reversed charge, and added a new
  pending one, and the open list refreshed without a reload. Not exercised:
  Plaid refresh with real connections (unit-tested only), mobile.
- **Adversarial review:** a fresh-context reviewer found and the branch fixed:
  a transaction removed, restored and removed again was never deleted again
  (the server now clears `removal_acknowledged` when it comes back); a removal
  of a row this device had not received was acknowledged (now held
  `missing-row`); a bank row could merge into one line of a split and then be
  lost to the coordinator (split lines are no longer fuzzy candidates, via a
  new `matchSplitChildren` option on Actual's matcher, default unchanged);
  over 10,000 acknowledgements failed every sync (now sent in batches of
  1,000); turning pending un-cleared a user's row (now only posting touches
  `cleared`); a later start date froze a written row (it now keeps following
  the bank). New split lines inherit the pending marker. Each fix has a test
  that failed first. Not fixed and documented as limits: overlap with rows
  another connector imported, a reconciled near-match absorbing a transaction
  (pre-existing), pending→posted under a new unlinked ID, transfer removal.
  Merged `origin/main` (slices 1 and 2 review fixes) afterwards; final runs:
  loot-core 1424 passed, 2 skipped; sync-server 864 passed; desktop-client
  1400 passed, 1 skipped; typecheck (core, web, sync-server, api) and lint
  clean.
- **Remaining:** held-row list with reasons and totals with/without pending
  (slice 5); the mapping screen (slice 3) — mapping is API-only for now;
  per-connection "sign in again" messages need the provider error code passed
  through the Plaid routes; a currency setting to replace the USD default.

### 2026-12-06 — W2 Slice 4: Second Review Round

- **Workstream/branch:** W2 slice 4 (ledger coordinator), fixes from a second
  self-review and the peer slice 2 session's adversarial review;
  `worktree-w2-slice4-coordinator` (PR #9).
- **Changes/decisions:** the server now clears a removal acknowledgement in the
  service whenever a later observation is not a removal (the repository upsert
  is plain again), and keeps acknowledged removals in the plan with
  `removalAcknowledged: true`; the app deletes a live row that reaches the
  budget after that (a late sync from another device) without acknowledging
  again. New hold `account-unavailable` for a new row whose mapped account was
  closed or deleted. The budget writes of `applyLedgerPlan` run in one
  `runMutator`, with the acknowledgement outside it. Acknowledgement batching
  walks one tagged list (batch size at least 1). Added and matched counts come
  from the rows themselves, so a split's lines are no longer counted.
  Duplicating a pending row gives a non-pending copy (`duplicateTransaction`
  in `shared/transactions.ts`). Removed the server's unused
  `acknowledgeProjection` and `LedgerProjection` alias and the loot-core
  re-export of the plan types. `refreshBanks` moved to
  `server/financial/bank-refresh.ts` and the session helpers to `session.ts`.
  `hasLedgerChanges` is shared by the notifications and the Bank Sync
  mutation. Declined: deriving `ACKNOWLEDGEMENT_BATCH` from the server's
  `MAX_ACKNOWLEDGEMENTS` (separate packages; a comment links them). New
  documented limits: backup restore holds `missing-row` rows, a bank change to
  a transfer row reaches a reconciled counterpart, a duplicated bank row is
  held `duplicate-rows`.
- **Validation:** each bug fix has a test that failed first (removal reset,
  acknowledged-removal deletion, unavailable accounts, split count,
  duplicate pending, mixed batch), and mutating each new branch turns its
  tests red. Final runs: loot-core 1435 passed, 2 skipped; sync-server 864
  passed; desktop-client 1400 passed, 1 skipped; typecheck (core, web,
  sync-server, api) and lint clean. The `runMutator` wrap has no test of its
  own (it changes no outcome a test can see); the suites run through it.
- **Remaining:** unchanged from the entry above.
- **Re-review of c19af5021 (slice 2 session):** no blocking issues; Sandbox
  run with real Sandbox data through ingestion, plan and `decideSync` passed.
  Fixed its should-fixes, each with a test that failed first: bank changes
  and removals on rows in a closed account are now held `account-unavailable`
  (a removal held this way is not acknowledged); a removal whose import ID is
  on another live row is held `duplicate-rows` instead of deleting one copy
  and leaving the other. The acknowledged-removal branch is folded into the
  one removal chain. Nits: `countAdds` uses a map; `ServerConfig` is no
  longer exported.
  Final runs: loot-core 1439 passed, 2 skipped; sync-server 864 passed;
  desktop-client 1400 passed, 1 skipped; typecheck (core, web, sync-server,
  api) and lint clean; mutating each new hold turns its tests red. End to end
  on the c19af5021 build: a sync with an acknowledged removal in the plan
  reported "up to date"; after the removed row came back live, Bank Sync
  removed it again without a second acknowledgement.

### 2026-12-06 — Land Night Shift Restyle on Current Main

- **Workstream/branch:** W7.1, worktree branch `worktree-w2-parallel`, merging
  `codex/big-money-rebrand` (`87d16deb2`) into current `main` (`55d97c87e`).
- **Changes/decisions:** the user approved the restyle after comparing
  before/after captures. Merged the rebrand and restyle code unchanged. All
  conflicts were documentation: kept `main`'s `AGENTS.md`, `PRODUCT.md`,
  `DESIGN.md`, roadmap, mockup archive, and `.agents/skills/` layout, and merged
  both sides' ledger entries by date. `DESIGN.md` section 0, the roadmap's W7.1
  note, and the root and desktop-client guides now say the theme and navigation
  are implemented and list where code and target differ: the shipped wordmark is
  `$knowthywealth` rather than the chosen cursor monogram, radius is 4px against
  a documented 6px, and Late is manual only.
- **Validation:** `yarn typecheck` passed for all 10 packages; `yarn test` passed
  for all 10 packages; `agent_files.py check` and `sync --check` passed. The dev
  build was opened with the demo budget: budget, reports, and settings rendered
  in Normal and Late at desktop width, and the budget page at 375px.
- **Not verified:** Docker visual regression snapshots were not regenerated and
  will not match. One 404 appeared in the browser console and was not traced.
  Native installers, real provider sign-in, and multi-user admin were not run.
  `.impeccable/design.json` describes the branch's earlier `DESIGN.md`.
- **Remaining:** build the cursor-monogram wordmark or change the decision;
  settle the radius; regenerate snapshots; W7.1 journeys and information
  architecture; W7.2 workflows. User-facing naming in agent docs still says Big
  Money while the app says Know Thy Wealth.

### 2026-12-06 — Adversarial Review Fixes and E2E Suite for Night Shift

- **Workstream/branch:** W7.1 restyle landing (PR 7), `worktree-w2-parallel`.
- **Review findings fixed:** an adversarial review of PR 7 found four
  should-fix issues. (1) Renaming the desktop app moved Electron's data folder;
  `legacy-data-dir.ts` keeps using an existing `Actual` folder (architecture
  ledger L006). (2) `pr-description-required.sh` let a missing or null body
  through and accepted any one-character change to the template; it now blocks
  those and requires text of its own under Description and Testing, and
  `git-guard.sh` runs the same check for `gh pr create --body-file` and refuses
  other `gh pr create` forms (moved to the separate PR-policy PR on
  2026-12-07). (3) Four README links pointed at pre-move paths.
  (4) `DESIGN.md` said Actual's old themes still load; they now map to Normal
  and Late, which the release note also says. Nits taken: the formula editor
  always uses CodeMirror's dark base, the Flathub publish job runs only
  upstream, and PR descriptions are named as exempt from the 🤖 prefix.
- **E2E suite:** first run since the restyle; 90 of 167 tests failed. Page
  models now open the floating account panel, use the phone tab bar and More
  page, and expect signed amounts (`+`/U+2212), the renamed copy, the Normal and
  Late picker, and the short month header below 360px. The report-card test
  now checks the figure stays inside its card, since Night Shift caps its size.
  The tour's "Getting Around" and "Add Your Accounts" steps pointed at sidebar
  elements that no longer render; they now target the top navigation and the
  account-panel button. Screenshot baselines were regenerated in Docker for the
  whole app, as the restyle changes every screen.
- **Late-mode collapse:** not a defect. A clean headless browser at 1280px
  showed Late after reload identical to Normal; the earlier capture came from a
  hidden browser pane.
- **Validation:** see the PR's Testing section for the final commands and
  counts.
- **Remaining:** the hook still cannot judge whether a description is good or
  whether a change is visual. CI cannot run on this fork (Depot runners).

### 2026-12-06 — Second Review Round on Night Shift (PR 7)

- **Workstream/branch:** W7.1 restyle landing (PR 7), `worktree-w2-parallel`.
- **Findings fixed:** a second adversarial review of the fixes found:
  - **Tour:** the "Add Your Accounts" step could not be completed: it
    spotlit the panel toggle, and the panel opened under the tour overlay. The
    step now opens the account panel and spotlights its Add account button.
    The tour closes the panel when it moves on, and the panel ignores presses
    on the tour's own buttons.
  - **Data folder:** the fallback would have shared upstream Actual's `Actual`
    folder, whose embedded server then fails on this fork's recorded
    migrations. The app now copies the folder once instead (architecture
    ledger L006, updated with the trade-off and the Windows Store gap).
  - **git-guard:** it blocked commands that only mention `gh pr create` and
    broke on quoted paths with spaces. It now matches only a real invocation,
    reads quoted paths, and resolves relative paths from the payload `cwd`.
    (Moved to the separate PR-policy PR on 2026-12-07.)
  - **Reports test:** its comment overstated what it covers.
  - **E2E retry loop:** `openAccountNavigation` retried the toggle, which
    could hide a toggle that ignores clicks. `goToAccountPage` now waits for
    the route to settle, and one press must open the panel.
- **Also fixed:** the mobile account filtering test could take its screenshot
  before the search applied (it only checked the list was non-empty); it now
  waits until only matching rows remain.
- **Validation:** see the PR's Testing section.
- **Not changed:** the screenshot fixture still captures `auto` and `dark`,
  which now render the same Normal theme, so a third of baselines duplicate
  another. Pruning it renumbers every baseline and is left for later.

### 2026-12-07 — Third Review Round on Night Shift (PR 7)

- **Workstream/branch:** W7.1 restyle landing (PR 7), `worktree-w2-parallel`.
- **Inputs:** two adversarial subagent reviews (of `3e1a05a16` and of the
  first fixes, `9dee91ddb`) and the W2 session's correctness and structural
  reviews.
- **PR policy split out:** at the user's direction, the PR-description rule,
  `pr-description-required.sh`, the git-guard `gh pr` body check and this
  round's fixes to it moved to their own PR off main. PR 7 keeps main's
  "leave the PR template blank" rule until that PR merges.
- **Data folder (L006):**
  - A symlinked `Actual` folder is copied from its target, and Chromium caches
    are skipped.
  - "Not copied yet" is decided by the folder's contents (no
    `global-store.json` or marker), not by whether it exists.
  - A failed copy leaves a marker, shows an error once the app is ready, and
    is retried on the next launch.
- **Sidebar:** removed the dead floating-sidebar state (`floating`,
  `alwaysFloats`, the pin toggle, `PrimaryButtons`, `PrimaryNav`). The client
  no longer reads the `floatingSidebar` pref; loot-core still stores it.
- **Tour:** step targets use test ids, not translated labels. The tour renders
  into a container marked `data-overlay-ignore`, so the account panel no
  longer names the tour.
- **Dead code:** removed `BackgroundImage.tsx`, `sidebar-redesign-light.css` and
  its export, `usesRedesignSidebarPalette`, and six unused `pageBackground*`
  tokens. This PR had already removed their last callers.
- **Shared values instead of copies:**
  - `styles.popoverShadow` (21 copies), `styles.narrowWidthMedia`,
    `styles.touchTarget`;
  - `APP_NAVIGATION_HEIGHT`;
  - one navigation model for the desktop bar, phone tabs and More page;
  - one `ReportOptionsToggle`.
- **useThemeColors:** depends on a theme key that `ThemeStyle` and
  `CustomThemeStyle` publish, not on a hand-kept pref list.
- **Translation keys:** product-name strings use `{{appName}}` with `APP_NAME`
  (`src/appName.ts`).
- **Recorded, not changed:** the six upstream report and budget files over
  1,000 lines keep their inline `isNarrowWidth` branches. Splitting them into
  per-report mobile wrappers would conflict with every upstream change to
  those files. Revisit when the reports are redesigned for W7.
- **User decisions (2026-12-07):** the 6px radius is decided. A stored `auto`
  or `light` theme loads as Normal, and Late turns on only from Settings;
  this is now normalized once, when global prefs load. The PR-policy change
  is a separate PR.
- **Validation:** see the PR's Testing section.

### 2026-12-07 — Fourth Review Round and User Decisions on Night Shift (PR 7)

- **Workstream/branch:** W7.1 restyle landing (PR 7), `worktree-w2-parallel`.
- **Inputs:** adversarial subagent review of `d62f1d341`; the user's decisions
  relayed by the W2 coordinator session.
- **Theme (user decision):** `normalizeStoredTheme` in
  `loot-core/src/server/preferences/theme.ts` is the one place a stored theme
  is mapped: `midnight` stays Late, anything else (`light`, `auto`, unknown)
  loads as Normal. Removed the light/auto handling from `style/theme.tsx`,
  the system-appearance rows from Settings → Themes, and
  `component-library/src/themes/light.css` with its export. Custom themes whose
  base is `light` sit on Normal. A theme value set after load (the e2e
  `setTheme` API) that names no palette renders Normal rather than no palette;
  the VRT fixture's first shot now checks that a stale `auto` looks like
  Normal, which its existing snapshots already showed. Only the Settings
  snapshot changed (the system-appearance rows are gone). DESIGN.md records
  Late as manual only and the 6px radius as decided; AGENTS.md no longer lists
  Late as undecided.
- **Fixed (blocking):** nine `t()` calls showed a literal `{{appName}}`
  because they did not pass `appName`. Test: `util/error.test.ts`, red without
  the fix.
- **Fixed (should-fix):** a crash during the data-folder merge was not
  retried, and a retry silently replaced settings written after a failed copy.
  The failed marker is now written before the merge, and replaced files are
  backed up (L006). Tests: "retries a merge that a crash cut short" (red
  without the fix) and the backup assertions in the retry test.
- **Moved:** the review's hook findings (heredoc apostrophes and
  double-quoted `$(gh pr create …)` hiding the call, quadratic masking) apply
  to the PR-policy PR and are fixed there.
- **Left as is:** loot-core still stores the unused `floatingSidebar` pref;
  removing a stored pref is out of scope for a restyle.
- **Validation (verified, 2026-12-07):**
  - `yarn typecheck`, `yarn lint:fix`, `python3 scripts/agent_files.py check`:
    clean.
  - `yarn test --no-cache`: 10 of 10 packages pass; after the last edits,
    web settings/style/hooks 339 passed, desktop-electron 18 passed,
    loot-core preferences 8 passed.
  - Docker e2e (`yarn vrt`, Playwright 1.61.1): 170 passed, 0 failed.
- **Commit:** see the PR 7 branch head after this entry.

### 2026-12-07 — PR Descriptions as Audit Log

- **Workstream/branch:** repository agent guidance, `ai/pr-description-policy`
  (split out of the Night Shift PR at the user's direction).
- **Changes/decisions:** the user asked for PRs to carry a description and, for
  visual changes, before/after proof. Replaced the "leave the PR template
  blank" rule (and its Chinese exception) in `pr-and-commit-rules.md`, root
  `AGENTS.md`, the committing skill, and the review rubric: agents fill in
  Description and Testing with a status per claim, leave Checklist boxes for
  the human, and commit before/after screenshot pairs under
  `docs/pr-evidence/`. `pr-template-blank.sh` became
  `pr-description-required.sh`, which blocks an empty or untouched-template
  body; wiring updated for Claude, Codex, and Cursor.
- **Shell check:** `git-guard.sh` checks the body file of every
  `gh pr create`/`new`/`edit` call it finds, refuses a create without a body
  file and an edit with an inline `--body`. `gh-pr-body-files.awk` finds the
  calls.
- **Review fixes (adversarial reviews of the earlier versions):**
  - Call detection moved from greedy sed to an awk scanner that joins
    continuations, masks quoted text, and checks each call.
  - Heredoc bodies are masked, so an apostrophe in a heredoc no longer hides a
    later `gh pr create`, and a mention inside a heredoc is not a call.
  - `$(…)` and backticks inside double quotes are code, so
    `url="$(gh pr create …)"` is checked; `$'…'` quoting is understood; the
    call ends at the `)` closing a substitution.
  - `then`, `do`, `else`, `{` and `!` before a call are recognised.
  - Masking output is built in chunks; a 300 KB command takes 1.6 s instead
    of 4 s.
- **Validation:** `sh scripts/agent-hooks/tests/pr-description.test.sh`: 73 ok,
  0 FAIL; with the previous scanner, 9 of the 13 new cases fail.
- **Known limits:** `sh -c`, `eval`, and flag values such as `sudo -u name`
  are not followed. The hook cannot tell whether a change is visual, so
  screenshots rest on the author and reviewer.

### 2026-12-07 — PR-Policy PR: Coordinator and Adversarial Review Fixes

- **Workstream/branch:** repository agent guidance, `ai/pr-description-policy`
  (PR 10).
- **Inputs:** the W2 coordinator's review of `fe681c998` and an adversarial
  subagent review of the same head.
- **Scanner (`gh-pr-body-files.awk`):** `#` comments are masked, so a comment
  apostrophe no longer hides later calls or blocks ordinary commands; `<<\EOF`
  delimiters, `<<<` here-strings and `<<` inside `((…))` are handled; calls
  after `)` (case arms), `timeout` and `xargs`, and numeric wrapper operands
  are recognised; `-Fpath` is read. The header now holds a fixed out-of-scope
  list (`sh -c`, `eval`, non-numeric wrapper values, quoted or variable
  command words, combined short flags, `gh api` pulls requests).
- **git-guard:** expands a leading `$HOME/`, `${HOME}/`, `$TMPDIR/` and
  `${TMPDIR}/` in a body-file path; its header names the PR-body check.
- **MCP:** `update_pull_request` is wired for Claude, Codex and Cursor;
  `pr-description-required.sh` checks it only when it sets a body.
- **Cursor:** `guard-shell.sh` forwards `cwd`, so relative body files resolve
  as they do under Claude. Corrected the "fails closed" comment in
  `before-mcp-github.sh`.
- **Docs:** a "Keep private data out of the PR" section covers the whole PR
  body (secrets, tokens, Plaid item and account IDs, output from runs against a
  real budget), and AGENTS.md points at it and at the committing skill again.
- **CI:** `agent-files.yml` runs `pr-description.test.sh` on ubuntu-latest
  (mawk).
- **Validation:** `sh scripts/agent-hooks/tests/pr-description.test.sh`: 99
  ok, 0 FAIL. The 26 new cases include 17 that failed before these fixes
  (16 on the old scanner and hooks, plus the Cursor case on the old adapter). `python3 scripts/agent_files.py
  check`: ok. The reviewer's probe scripts pass except the documented
  `sudo -u name` gap. A 300 KB command scans in 1.5 s.
- **Not run:** mawk and gawk locally (neither installed); CI covers mawk.

### 2026-12-07 — Night Shift Follow-ups After PR 7 Landed

- **Workstream/branch:** W7.1 restyle, `ai/night-shift-followups` (off main
  after PR 7 and PR 10).
- **Inputs:** adversarial subagent review of PR 7's final head `0d6314de6`,
  which finished after PR 7 merged; the coordinator session's PR 7 re-review
  cleanup list; a second adversarial review of this PR.
- **Fixed:**
  - Storybook imported the deleted `light.css` and failed to build; its
    toolbar now offers Normal and Late, an unknown theme global falls back to
    Normal, and Storybook's own chrome is Night Shift. CI's build workflow now
    builds Storybook.
  - `migrateStoredTheme` (loot-core `preferences/theme.ts`) runs when global
    preferences load: under a stored `auto` with a theme in the old
    dark-appearance slot, the slots swap so that theme is the one shown, and
    the result is written back. Preferring the dark slot under `auto` was
    approved by the coordinator session.
  - Legacy data merges back up per attempt, skipping files identical to the
    old app's copy, building each backup in a `.partial` folder; the first
    version (keep only the first backup) could lose data written between two
    attempts. The finished marker is written before the failed one is
    removed (L006).
  - PR body scanner: `$(…)` command substitutions, escaped spaces before `#`,
    `${x// #/y}`, and an unclosed `((` no longer confuse it. `git-guard`'s
    push-to-main check also reads each `git push` command's own words, on top
    of main's whole-command check (see the eighth review below: one command
    holding both a push and `gh pr create --base main` is still blocked).
  - Coordinator cleanup: `useMetaThemeColor` keys on `useThemeKey()` with no
    purple fallback; `usePreferredDarkTheme`, `darkThemeOptions`, the
    `prefers-color-scheme` listener in `useThemeColors` and ThemeStyle's dead
    branches are gone; `44` literals use `styles.mobileMinHeight`; the
    floating sidebar uses `styles.shadowLarge`, which makes its shadow
    lighter (`floatingShadow`, 25%, instead of `overlayBackground`, 65%).
    The PR rules doc lists the
    template sections before the privacy section again.
  - Second review (of `ac9ae732b`), nothing blocking:
    - The theme write-back is one `multiSet`, so a crash cannot save the new
      theme without the swapped slots, and a failed write is logged instead
      of failing the preference load.
    - A slot holding upstream's `'null'` (its way of clearing a slot) counts
      as empty, so it no longer displaces the light-slot theme.
    - `git-guard` joins backslash-newline continuations before reading a push,
      closing a bypass the scoping had opened.
    - Crashed backups' `.partial` folders are removed.
    - `index.html`'s theme colours are Carbon instead of Actual's purple.
  - Third review (of `b65340cdd`), nothing blocking:
    - `git-guard` joined continuations with a space; the shell joins them with
      nothing, so a word split across lines got through.
    - The `.partial` sweep removed every unfinished backup, including one
      another launch was still writing (no single-instance lock); it now
      removes only those whose name shows they started over an hour ago.
    - A JSON array no longer counts as an installed theme.
  - Coordinator review (of `b65340cdd`), one blocking item, fixed: the
    push-to-main check cut a push at the `&` of a redirection (`2>&1`, `&>`)
    or at a quoted `;`, so `git push 2>&1 origin main` passed. The new
    `scripts/agent-hooks/push-words.awk` splits the command into simple
    commands the way the shell does (quotes, escapes, continuations,
    redirections, subshells), replacing the quote-unaware splitter. Also
    from that review: `hasSameContent` compares in 1 MiB chunks (a same-size
    file over 2 GiB made every copy fail), and the L006 wording on `.partial`
    folders is exact.
  - Fourth review (of `b3f51d305`), nothing blocking: stripping quotes made
    commit messages such as "Do not git push to main" or "Add -f" read as
    pushes. A push now counts only when `git push` starts a simple command
    (after `VAR=value` prefixes), flags are checked word by word, and a quoted
    phrase stays one word. `(git push origin main)`, `git push origin +main`
    and `git push -uf origin feat` are now blocked too.
  - Fifth review (of `e6288addf`), one blocking item, fixed: requiring
    `git push` to start a simple command let wrapped pushes through that
    main's guard blocks (`sudo`, `env`, `time`, `xargs`, `!`, `if … then`,
    `{ … }`), and an apostrophe in a `#` comment or heredoc swallowed a later
    push. The guard now finds the words `git … push` anywhere in a simple
    command (skipping git's own options, so `git -C dir push` counts), and
    `push-words.awk` drops comments, reads heredoc bodies as plain lines and
    keeps `${…}` literal. A 77-case corpus run through main's guard and this
    one shows no case main blocks that this allows, under `sh` and
    `/bin/dash`. Stale `.partial` backups are now swept on every launch,
    including ones that skip the copy.
  - Coordinator comparison (of `acdb72338`), one regression, fixed: a ref
    fed through stdin (`echo main | xargs git push origin`, or a `<<< main`
    here-string) never appears after `push`. A push under `xargs` now falls
    back to main's whole-command check, and `push-words.awk` reads `<<<` as
    a here-string instead of a heredoc whose delimiter swallowed the ref.
  - Sixth review (of `acdb72338`), blocking: the per-command parser still
    missed shell constructs main's whole-string check caught (escaped `#`,
    `${…}` contents, heredoc bodies, `$'…'`). The guard now runs main's
    original whole-command check (with only gh's `--base`/`--head main`
    neutralised) and the parser, and either blocks, so it can no longer be
    weaker than main. Both corpora (82 and 83 cases) show no case main
    blocks that this allows, apart from the intended
    `git push … && gh pr create --base main`. The stale-backup sweep is
    best-effort (a locked folder no longer stops startup).
  - Seventh review (of `62a2ba3f3`, fresh-context subagent), one should-fix,
    fixed by the coordinator: the `--base`/`--head main` neutralisation had no
    left boundary and was not limited to gh, so `feat-B main`, `-o -H main` or
    `-o --base main` inside a pushed command were rewritten too, and a push to
    main hidden behind a `$'…'` misparse or a quoted `bash -c`/`eval` got
    through (main 2, this 0). The rewrite now applies only to a flag that is
    its own word inside a `gh … pr …` command with no `;`, `&`, `|` or newline
    in between. The xargs fallback reads that rewritten command, so
    `git branch --show-current | xargs git push -u origin && gh pr create --base main`
    is allowed. The is_git gate also accepts `'git` and `"git` (a quoted
    `bash -c 'git push …'` with no other git word was skipped, on main too).
    Seven new hook cases; six fail against `62a2ba3f3`. The reviewer's 52
    cases and the coordinator's 61 show no case main blocks that this allows
    apart from the intended `gh pr create --base main` relaxations; the earlier
    "never weaker than main" claims above held only for those corpora.
  - Eighth review (of `d051013d6`, fresh-context subagent), blocking, fixed by
    the coordinator: the gh exemption had no command-position anchor, so
    option values inside a push (`--repo gh --repo pr --repo -B main`, or
    `-o gh -o pr -o -H main`) posed as a gh command and hid the real ref; the
    reviewer confirmed a real push to a local bare remote. Each narrowing of
    the exemption reopened a bypass, so it is gone: the whole-command check is
    main's own, unchanged, and the per-command reader only adds blocks. As on
    main, `git push … && gh pr create --base main` in one command is blocked;
    run the two separately. Four new hook cases (three bypasses, one
    standalone `gh pr create --base main` allowed); 180 ok. Across the
    coordinator's 61 cases and the reviewers' 52 and 94, no command main
    blocks is allowed here.
- **Left as is:**
  - `.impeccable/design.json` still lists `light.css` until it is regenerated.
  - The legacy marker order has no dedicated test.
  - `preferredDarkTheme` is still loaded and saved, but nothing reads it.
  - A symlinked file in the new folder is written through by the merge, as
    before this change.
  - `hasSameContent` reads synchronously, before the app window opens.
  - The desktop app takes no single-instance lock, so two launches at once
    can still race over the legacy copy (`.copying` folder), as before.
  - The push-to-main guard is best-effort: it does not catch a push run via
    `sh -c '…'`, `eval` or an alias, or a ref named by a variable. It blocks
    `--force-with-lease` too, which still needs the user's confirmation.
- **Validation (verified):**
  - Typecheck and lint are clean.
  - `yarn test --no-cache`: `success: 10`.
  - Storybook build succeeds, and a stale `globals=theme:light` URL renders
    Normal in the built Storybook.
  - Hook tests `pr-description.test.sh`: exit 0, 169 cases. The
    redirection, quoted-separator and continuation cases fail against
    `b65340cdd`'s guard, and the xargs/here-string cases against
    `acdb72338`'s. An 82-case corpus gives identical results under
    `sh` and `/bin/dash`, with no case that main's guard blocks and this
    one allows.
  - Agent files check: ok.
  - The new migration, backup and scanner tests fail without their fixes.
  - Docker Playwright/VRT on `b65340cdd`: `170 passed`, no flakes, no
    snapshot changes. Later commits touch no rendered UI.

### 2026-12-08 — W8.1 Background Job Framework

- **Workstream/branch:** W8.1 (scheduled jobs), `claude/w8-jobs-b1e84a`.
- **Decision (user, 2026-12-08):** an in-process scheduler on SQLite, chosen
  over a library with Redis or Postgres and over a separate worker process;
  the user then asked for cron expressions. Recorded as architecture ledger
  L007; contract in [JOBS.md](JOBS.md).
- **Changes:** `packages/sync-server/src/jobs/` (models, errors, schema,
  repository, service, timing, worker, runtime), migration
  `1796808600000-jobs`, `croner` 11.0.1 for cron times, `/health` gains a
  `jobs` summary only when a job type is registered, SIGTERM/SIGINT stop jobs
  first only then. Owner kinds include `profile`, agreed with the W6 session;
  the W1 session writes the `connectors.refresh` handler on this API.
- **Review (fresh-context subagent):** no blocking findings. Fixed: a worker
  waking from a stall could recover and rerun its own job, and a stale run
  could overwrite the new run's record (leases are now fenced per run, and a
  tick renews its own leases first); lease renewal and takeover were untested;
  this ledger entry was missing. Nits fixed: a lost job keeps no pending
  rerun, a cancelled lost job stores no error, a stale payload fails as
  `INVALID_PAYLOAD`, `/health` is unchanged when jobs are off.
- **Owner check (W6 request):** `registerOwnerCheck(kind, check)` runs before
  every attempt and before a schedule queues a job. An inactive owner's jobs
  fail as `OWNER_INACTIVE` without running; a check that throws retries as
  `OWNER_CHECK_FAILED`; inactive owners' schedules queue nothing.
- **Second review (fresh-context subagent):** no blocking findings. Fixed:
  schedules kept creating failing jobs for a disabled owner; no test for a
  throwing check; ledgers not updated for the owner check. Nits fixed: the
  attempt cap comes from the stored job, a failing schedule no longer stops
  claims, startup runs no health query when jobs are off.
- **Third review (last commit only):** no blocking findings. Added tests for
  the stored attempt cap and a broken schedule (each fails with its fix
  reverted); a due schedule whose owner check throws now queues its job for
  the worker to retry instead of skipping the run.
- **Coordinator review of 769e27338:** two bugs, both fixed test-first (each
  test fails with its fix reverted). An enqueue that joined a running job
  whose cancel was requested was lost; it now marks a rerun, and `finish` and
  lease recovery requeue the job fresh. One schedule croner could not
  evaluate rolled back every schedule each tick; each schedule now runs in
  its own savepoint, and a broken one is pushed out an hour and logged by id.
  Nits fixed: `retryAfterMs` is capped at a week and `runAt`/`firstRunAt`
  must be whole epoch milliseconds (a huge value broke reads); a handler
  ignoring its timeout is logged and counted as `overrunning` in health; a
  `jobs_finished` index keeps `/health` off a table scan; JOBS.md now says
  the claim's guarded UPDATE, not `IMMEDIATE`, is what the two-process test
  proves; `firstRunAt` applying only on create is documented; SIGTERM/SIGINT
  re-raise the signal after stopping jobs instead of exiting 0.
- **Validation:** see the PR's Testing section.
- **Remaining:** a real job through the framework (W1's refresh), pruning of
  finished jobs, an authenticated status route with its first caller, startup
  and shutdown docs, the rest of W8.

### 2026-12-08 — W8.1 Job Framework Follow-up After PR 14 Landed

- **Workstream/branch:** W8.1, `claude/w8-jobs-followup`, from main
  `472b31e23`.
- **Changes (coordinator's post-merge review):** a test that a rerun asked
  for with `rerunIfRunning` is dropped when the running job is then cancelled,
  by `cancel()` or `cancelOwner()` (each fails alone when its rerun clearing is
  removed; it matters because `finish` now requeues a cancelled run with a
  pending rerun). JOBS.md's joining rules now say a rerun of a running job
  uses the original payload and runs when the current run ends, ignoring the
  joining request's `payload` and `runAt` (documented rather than changed).
  The broken-schedule console line no longer prints the caller-chosen
  schedule id, only the type and owner kind; the id stays on the debug
  channel. JOBS.md notes that the `jobs_finished` index reaches only
  databases migrated after it was added (dev databases only).
- **Validation:** see the PR's Testing section.
- **Remaining:** unchanged from the W8.1 entry above.

### 2026-12-08 — User Accounts: Sign Up, Log In and Per-User Data (W6.1a)

- **Workstream/branch:** W6.1a, `user-accounts` (base `3ad562d7a`).
- **Decisions (user):** built-in accounts on one locally hosted server at a
  fixed address; bank data per user, shared by that user's budgets; password
  reset only by a server command; no email verification, sharing or
  self-service reset; budgeting without a server stays a developer tool.
- **Server:** `src/auth/` adds email and argon2id accounts, hashed 30-day
  sessions, sign-up, log-in and log-out, rate limited. The first account is the
  admin. Actual's shared password, header and OpenID sign-in, `/admin` and
  `/openid` are off. Budget files are owner-only, with no admin bypass,
  `/secret` included. Plaid and `financial_*` rows are keyed by `user_id` and
  re-sealed by migration. The legacy bank-sync connectors (GoCardless,
  SimpleFIN, Pluggy, Akahu, Enable Banking) and their global secrets are
  admin-only. `reset-user-password` is a server command.
- **Client:** Log in and Sign up replace server setup. Local budget copies are
  tagged with the account (`accountUserId`), listed only to it, and refused to
  others. Outside local mode the last budget reopens at startup only with an
  account on the device. Session tokens are kept out of `metadata.json`,
  exports and imports.
- **CLI/API:** a password login needs an email (`--email`, `ACTUAL_EMAIL`). A
  session-token login records its account so tagged budgets open.
- **Review:** an adversarial fresh-context review raised 10 findings. All are
  fixed or documented: tokens in metadata, global connector secrets, the
  `/secret` admin bypass, CLI/API login, import tags, startup auto-open, email
  enumeration on sign-up (accepted), the e2e skipped by default, the PLAID.md
  setup text, and downgrade (unsupported).
- **Coordinator security review (of `ccc9966b3`):**
  - The bank-redirect routes `GET /gocardless/link` and
    `/enablebanking/auth_callback` are public again. The admin check now runs
    inside those routers, after the redirects.
  - Sign-up answers `needs-operator` on a server that used OpenID.
  - The `reset-password`, `enable-openid` and `disable-openid` scripts are
    removed.
  - The decoy hash is computed at load.
  - Log-in and the claim cap password length.
  - Sign-up, log-in and password changes have separate rate limiters.
  - New: an upgrade test from a database built by stock Actual's migrations
    and password bootstrap.
- **Invite-only sign-up (user decision, 2026-12-08, "First account, then
  invites"):** the first sign-up claims the server and becomes its owner.
  After that, `/account/signup` answers `invite-required` or `invalid-invite`
  before checking the email or hashing the password, the claim path included,
  and a server that used OpenID still answers `needs-operator`. An `invites`
  table (migration `1796932800000`) stores only token hashes. Invites last 7
  days and are used up in the sign-up transaction. The owner uses **Invite
  someone** or `POST /account/invites`; the operator uses `create-invite`.
  New tests cover a second sign-up without an invite, a valid, used, expired
  or unknown invite, owner-only creation, a race on one invite, and a stranger
  who cannot reach `/plaid` or `/financial`. The invite tests were
  mutation-checked.
- **Coordinator re-review (of `4caaa0de1`):**
  - Must-fix: a stock server that bootstrapped a password and then enabled
    OpenID kept the inactive password row and the shared user, so the old
    password could claim an admin account. Now only an active password with no
    OpenID row can be claimed; otherwise sign-up answers `needs-operator`. A
    regression test in `upgrade-from-actual.test.ts` failed before the fix.
  - Invites count only while their creator is an enabled admin.
    `revoke-invites` ends every unused invite.
  - Simultaneous first sign-ups are tested.
  - Sign up drops `?invite=` from the URL, and the web app sends
    `Referrer-Policy: no-referrer`.
  - The current password is length-capped on change.
  - `POST /invites` is rate limited.
- **Validation:** `yarn typecheck` and `yarn lint:fix` are clean. Tests
  passed: sync-server 906 (911 after the security review, 932 with invites);
  loot-core 1470 (2 skipped) plus 15; desktop-client 1402 (1 skipped); cli
  220; api 42. The `accounts-auth` e2e (owner signs up, invites one person,
  refused without, used or bogus invites) passes on the host against a fresh
  HTTPS server. `create-invite` was run against a built server. The new deny
  and scrub tests were mutation-checked.
- **Not verified:** the e2e in Docker (containers never left "Created"), and
  the interactive prompt of `reset-user-password` (its logic is covered by
  `auth.test`).
- **Remaining:** household sharing and per-user secrets for the legacy
  connectors (W6; W6.2 profile invites will extend the `invites` table),
  listing and revoking invites, and an e2e run in CI once one exists.

### 2026-12-08 — W1.1 Refresh Core: Connector Contract and Plaid Connector (PR 1a)

- **Workstream/branch:** W1.1, `claude/w1-connectors-ed7b3f`, on main at
  472b31e23 (W8 jobs merged).
- **Plan:** the W1 plan was reviewed adversarially before building. Blocking
  findings were adopted: Plaid tables are re-keyed by W6's profile ownership
  (decided by the user), health and refresh are provider-neutral rather than
  keyed by Plaid Item, refresh respects which products an Item has, and the
  error taxonomy is finer. Scheduling, retries, and locking belong to W8.
- **Changes:** `src/connectors/` (`models.ts` contract and action taxonomy,
  `refresh.ts` with `connectorRefreshJob`, `parseRefreshPayload`,
  `refreshKey`, `enqueueRefresh`); `src/plaid/connector.ts` (product-aware
  collect, Plaid error classification); `refreshAccounts` now also returns
  the account count; `#connectors/*` import alias. Architecture ledger L009,
  PLAID.md "Refresh Connector", ROADMAP W1 note, sync-server guide row.
- **Deliberately not in this PR:** registering the job, the
  `connection_health` table, the refresh route, webhook-triggered refresh,
  and the ITEM webhook status fix. Each needs the job's profile owner to
  resolve a Plaid store. Correction after #12 merged: Plaid Items are owned
  by a user since W6.1a, not yet by a profile, so registration waits on how
  a profile owner maps to that user scope (open with W6; ledger L009).
- **Validation:** see the PR's Testing section. Mutation checks: removing the
  owner check, the product filter, the ingestion-failure throw, or the
  coalescing key each turns a test red. An abort pass-through was found
  redundant (the framework decides outcomes from the abort reason) and removed.
- **Review (fresh-context subagent):** no blocking findings. Fixed
  test-first (each new test failed before its fix): the rate-limit branch
  read `error_code` although `RATE_LIMIT_EXCEEDED` is Plaid's `error_type`;
  one product with nothing to collect (`NO_LIABILITY_ACCOUNTS`, …) failed or
  retried the whole connection and now is skipped as `not_supported`;
  `USER_PERMISSION_REVOKED` and `ADDITIONAL_CONSENT_REQUIRED` were retried
  instead of asking to sign in again; `INVALID_REQUEST`/`INVALID_INPUT` types
  were retried; an Item with no product metadata refreshed accounts only and
  reported success. Nit fixed: the original error now goes to the
  `actual-sensitive:connectors` debug channel.
- **Coordinator review (after #12 merged, merged main in with a normal
  merge; the connector ledger entry is now L009):** fixed test-first. The run
  signal now reaches every Plaid request and is checked between transaction
  pages and before each commit (abort on page 2 leaves cursor and records
  unchanged). Refresh reads one Item's metadata instead of decrypting every
  Item. `ITEM_NOT_SUPPORTED`, `MFA_NOT_SUPPORTED`, the 1,000-page limit, an
  unreadable token, and undecryptable stored data stop without retrying. A
  product skipped as `not_supported` clears its stored holdings or
  liabilities. Ingestion failures have their own message, and retry messages
  stay true once a job gives up. Added a connector-level test for
  `TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION`. Mutation checks: dropping
  the signal from a request, the page abort check, the snapshot clearing, or
  the single-Item lookup each turns a test red.
- **Remaining:** PR 1b after W6 (registration, health, route, webhook),
  then the Connections UI, include/ignore and per-account freshness, and the
  W1.2–W1.4 plans.

### 2026-12-08 — W1.1 Refresh Follow-up After PR 16 Landed

- **Workstream/branch:** W1.1, `claude/w1-refresh-followup`, from main
  `b89673661` (#16 merged).
- **Changes (coordinator's review of #16):** `vault.open` turns any decipher
  or JSON failure (a wrong key, a value moved to another record, tampering)
  into `Invalid Plaid ciphertext`, so refresh stops as
  `PLAID_DECRYPT_FAILED` instead of retrying it as a provider outage.
  `clearSnapshot` checks the run signal before clearing. A refused write
  because another run saved first is `COLLECTION_CONFLICT` with its own
  message, not "the provider could not be reached". Docs no longer say W6
  will move Plaid Items to profiles: they are user-owned since W6.1a, and
  the open decision is recorded in L009.
- **Tests:** sealing under one key and reading with another; aborts that
  land just as `/accounts/get` or a one-page `/transactions/sync` returns,
  and just before `clearSnapshot`. These reach the service's own checks
  through a client wrapper, because axios already throws on an aborted
  signal after a response. Each fails with its check removed.
- **Validation:** see the PR's Testing section.
- **Remaining:** agree the owner mapping with W6, then PR 1b.

### 2026-12-08 — W6.1 slice 1: financial profiles own bank data

- **Workstream/branch:** W6.1, `claude/w6-profile-ownership` (on main
  `7920220f6`, after user accounts). A budget-keyed prototype (`913f28354`)
  stays local as reference only.
- **Decisions (user, 2026-12-08):** a financial profile with members owns bank
  data (personal profile per person; households in W6.2); the admin bypass
  stays removed; Actual's other connectors become per profile (next slice);
  one bank account can feed several budgets.
- **Changes:** `src/profiles/` (schema, repository, service, migration);
  migration `1796976000000-profiles` moves user-keyed Plaid and financial data
  to personal profiles, mapped accounts to `financial_account_links` and budget
  rows to `financial_transaction_links`, re-sealing every value;
  `requireProfileMiddleware` and `requireProfileBudgetMiddleware` on `/plaid`
  and `/financial`; the financial service reads and writes one budget's links;
  sign-up creates the personal profile in its transaction; `deleteUser`
  cancels the person's and the profile's jobs; `app.ts` registers
  `profiles.isActive` as the jobs owner check. Contract in
  [PROFILES.md](PROFILES.md), decision L010. #12's migration now keeps its own
  frozen user contexts.
- **Coordination:** W1 (connection health keyed by `profile_id`, after this
  migration) and W8 (owner `{ kind: 'profile', id }`, owner check) agreed the
  owner contract; W6.2 invitations will extend #12's `invites` table.
- **Checks:** sync-server suite, typecheck and lint (results in the PR). Deny
  tests were mutation-checked: removing the budget-profile middleware, the
  Plaid owner filter, the jobs cancel, the sign-up profile, the enabled-member
  check and the service's budget check each turned a test red.
- **Remaining:** per-profile secrets for SimpleFIN, GoCardless, Pluggy, Akahu
  and Enable Banking; the CLI sidecar's profile scope; W6.2
  ([plan](../../plans/w6-2-sharing.md)).

### 2026-12-08 — W6.1 follow-up after PR 18: budget owner changes

- **Workstream/branch:** W6.1, `claude/w6-transfer-links` (on main
  `2e58eeca7`, after #18), from the coordinator's security review of #18.
- **Changes:** `updateFileOwner` and `transferAllFilesFromUser` drop the links
  of profiles that no longer hold the budget, atomically with the owner change
  (`dropFormerHolderLinks`); before, the old owner's links blocked the new
  owner's mapping with a 500 and came back if the budget returned. The
  financial repository answers a cross-profile UNIQUE conflict with the
  409 reasons. Both table rebuilds (L008's and L010's migrations) refuse to
  run when `foreign_keys` is still on, as inside an outer transaction, where
  dropping tables would cascade away kept rows.
- **Checks:** each new test failed before its fix; sync-server suite,
  typecheck and lint (results in the PR).
- **Remaining:** a startup test that `registerOwnerCheck('profile')` is wired
  comes with W1's `connectors.refresh` registration.

### 2026-12-08 — W1.1 PR 1b: Register the Refresh Job, Schedules, and Webhooks

- **Workstream/branch:** W1.1, `claude/w1-refresh-register`, from main
  `2e58eeca7` (#18, profiles own bank data).
- **Changes:** `src/background-jobs.ts` registers the profile owner check
  (moved from `app.ts`) and, when Plaid is configured, `connectors.refresh`
  with a resolver whose scope is the owner's profile id; an invalid Plaid
  configuration logs once and registers nothing. `app.ts` schedules every
  existing Item at start. `scheduleRefresh`/`unscheduleRefresh` (six hours,
  same key as on-demand). Link completion schedules and queues a refresh;
  removing an Item unschedules it; scheduling failures never fail the
  request; removal also cancels a queued or running refresh. A newly stored
  webhook that brings data (`SYNC_UPDATES_AVAILABLE`, Holdings/Liabilities
  `DEFAULT_UPDATE`, `LOGIN_REPAIRED`) queues a refresh with `rerunIfRunning`;
  a repeat delivery and the legacy Transactions codes queue nothing. Startup
  scheduling removes the other Plaid environment's schedules, and one failing
  Item does not stop the rest. ITEM webhooks only
  set `attention_required` for `ERROR`, `PENDING_EXPIRATION`,
  `PENDING_DISCONNECT`, `USER_PERMISSION_REVOKED`, `USER_ACCOUNT_REVOKED`
  (before: every code but `LOGIN_REPAIRED`). `store.connections()`,
  `createPlaidRuntime(env)`, `getPlaidRuntime()` exported.
- **Coordinator review (must-fix):** a webhook's event id was the body hash
  alone, and Plaid's bodies carry no id or time, so every later identical
  event (`SYNC_UPDATES_AVAILABLE`, `ERROR`, `LOGIN_REPAIRED`) was a
  "duplicate": no refresh, no status change. The id is now the body hash with
  the signed `iat`; only a replay is a duplicate. Also: Link completion
  enqueues with `rerunIfRunning`; DELETE cancels before removing and
  unschedules after; startup stops refreshes of Items no longer stored
  (new read-only `listSchedules(type)` in the jobs module, JOBS.md); and
  `startBackgroundJobs(db, plaid)` is the one startup entry `app.ts` calls.
- **Deliberately not here:** `connection_health`, per-account
  `last_collected_at`, and a refresh/status route: each lands with the
  Connections UI that calls it (no route without a caller).
- **Validation:** `yarn typecheck` and `yarn lint:fix` clean; sync-server
  tests all pass. Mutation checks: removing the profile owner check, the
  repeat-delivery guard, the ITEM status table, unscheduling, cancelling on
  removal, the webhook route's queueing, the other-environment cleanup, or
  adding a legacy Transactions code each turns a test red. Adversarial
  fresh-context review: no blocking findings; its four should-fix items
  (environment-switch schedule leak, legacy webhook codes, untested webhook
  route and startup scheduling, stale docs) and four nits are fixed.
  After the coordinator review: replaying vs. re-signing the same body,
  ERROR→LOGIN_REPAIRED→ERROR status, rerun on a second completion, cancel
  before Plaid's remove, and orphan cleanup each have a test that fails
  without the fix (mutation-checked). Live Sandbox run (scratch test, not
  committed): Link completion → schedule + refresh succeeded, 14 accounts and
  18 transactions ingested; removal cancelled a queued refresh and dropped
  the schedule. Webhook delivery not run live (needs a public URL).
- **Remaining:** the Connections UI (PR 2) with health and status routes,
  include/ignore and per-account freshness (PR 3a), the mapping screen, and
  the W1.2–W1.4 plans.

### 2026-12-08 — W6.1 slice 2: per-profile, encrypted connector secrets

- **Workstream/branch:** W6.1, `claude/w6-profile-secrets` (on main
  `5355c52c0`). Plan: [plans/w6-1-slice2-profile-secrets.md](../../plans/w6-1-slice2-profile-secrets.md).
- **Decisions (user, 2026-12-08):** existing secrets move to their owners;
  secrets are encrypted at rest with the server key.
- **Changes:** `profile_secrets` and its migration
  (`1797019200000-profile-secrets`, `profiles/secrets.ts`); `secretsService`
  is per profile; `/secret` and the five connectors use the profile
  middleware instead of the admin gate; `profiles/request-scope.ts` carries
  the profile to connector code below its router; Enable Banking remembers
  which profile started each authorization; deleting a budget no longer
  clears secrets (they are the profile's). After review: without the key the
  server still starts and old secrets wait until a start with it; a new
  SimpleFIN token clears that profile's old access key; `DELETE /secret`
  always acts on the profile; Enable Banking configure refuses without the
  key before contacting the provider. App: status still says
  `source: 'global'`; the SimpleFIN modal no longer clears a budget's pair
  after saving shared credentials (it would delete the token just saved).
  Coordinator review: the migration decides owners once (no re-planning at
  boot; secrets held without the key wait already given to a profile), drops
  per-budget secrets on budgets shared through `user_access` and secrets with
  no owner, and picks the server owner deterministically.
- **Checks:** sync-server suite, typecheck and lint (results in the PR);
  mutation checks on Enable Banking's owner check and on profile-keyed reads.
- **Remaining:** slice 2b (the app's connector settings for everyone, status
  `source`), slice 3 (CLI sidecar scope).

### 2026-12-08 — W6.1 slice 2 follow-ups (coordinator review of #21)

- **Workstream/branch:** W6.1, `claude/w6-secrets-followups` (on main
  `08acff5a4`).
- **Changes:** PROFILES.md states why the migration's owner rule is an
  accepted residual (rows have no author; admins, previous owners and,
  upstream, Enable Banking `/configure` could write a budget's secrets) and
  that the shared-budget drop is conservative. Waiting secrets are sealed only
  with a key that opens the oldest profile secret and the oldest Plaid token;
  while they wait, saving a secret under a key that fails that check is
  refused (review finding: a value saved with the wrong key could otherwise
  pass the check). The startup warning
  counts superseded secrets. Rollback tolerates a store without the waiting
  table. Enable Banking comments describe what the cached result is for.
- **Checks:** sync-server suite, typecheck and lint (results in the PR); new
  tests for poll collection and the 30 s clearing in Enable Banking, the
  anonymous-owner preference, keeping a secret set while one waited, and the
  wrong-key refusal, each shown to fail with its code removed.
- **Remaining:** slice 2b, slice 3.

### 2026-12-09 — W6.1 slice 2b: connector settings for everyone in the app

- **Workstream/branch:** W6.1, `claude/w6-connector-settings` (on main
  `2d525e071`).
- **Changes:** SimpleFIN and Pluggy status answer `source: 'profile'`
  (`BankSyncCredentialSource` is `'profile'`). The app offers every provider's
  setup whenever the server is online, saves secrets without a budget, drops
  the "For this budget only" switch, the "global"/"this budget only" badge,
  the per-budget reset hint and the permission warnings, and says the
  credentials are the person's own. Enable Banking's setup no longer requires
  the administrator permission; a missing GoCardless setup offers Configure to
  anyone. `useCurrentAccess` and `getPermissionWarning` are gone (no callers
  left). The SimpleFIN modal no longer clears the access key itself (the
  server does).
- **Finding:** outside OpenID multi-user mode the old `isAdmin` was always
  true, so only Enable Banking's direct permission check actually blocked
  non-admins before this change.
- **Checks:** results in the PR; before/after screenshots in
  `docs/pr-evidence/connector-settings/`, taken as an invited non-admin on a
  local dev server with the demo budget and a fake token.
- **Review:** fresh-context review found nothing blocking. Fixed: a hook test
  (non-admin may configure every provider; nothing offline) with real server
  context and store, the conditional expect in `bank-sync-access.test.ts`, the
  unused `fileId` on loot-core's `secret-set`, and stale L008 lines. Not
  added: a non-admin AccountSyncCheck test, since the removed gate was always
  true without OpenID and no test could tell the two apart.
- **Remaining:** slice 3 (CLI sidecar scope).

### 2026-12-09 — W6.1 slice 3: CLI categorization feedback per person

- **Workstream/branch:** W6.1, `claude/w6-cli-sidecar-scope` (on main
  `f7d575a90`).
- **Decision (coordinator, for the user):** key the feedback sidecar by the
  signed-in person (`userId` from `subscribe-get-user`), not the financial
  profile: no new server route, one-to-one today, corrections are personal.
  Household sharing of corrections is an open W6.2 question.
- **Changes:** `openReviewState` takes the user ID and refuses an empty one;
  `actual categorize` refuses when the server cannot confirm who is signed in.
  An unscoped file is claimed once: renamed `.claiming-<scope>` (so nobody else
  can), copied into the person's file, kept as `.claimed-<scope>`; a claim that
  stopped half way is finished by the same person only.
- **Checks:** results in the PR.
- **Review:** fresh-context review found nothing blocking. Fixed: the claim
  now prints a notice (to the claimant and to anyone who starts empty after
  it), a claim stopped after writing the new file is tidied, an unreadable
  file is named in the error, and a test covers the user ID wiring. Left as a
  documented limit: an older CLI on the same device writing a new unscoped
  file after the claim.
- **Remaining:** W6.1 is built; W6.2 waits on the user's sharing decisions.

### 2026-12-09 — Several bank accounts in one budget account; W6.2 deferred

- **Workstream/branch:** W2 contract with W6, `claude/many-to-one-links` (on
  main `242f5a299`).
- **Decisions (user, relayed by the coordinator):** "Multiple bank accounts can
  lead to 1 budget account"; "Don't worry about sharing or roles too much, just
  leave the possibility open to share and keep users separate".
- **Changes:** migration `1797062400000-shared-actual-accounts` rebuilds
  `financial_account_links` without `UNIQUE(file_id, actual_account_id)`
  (`financial/links-migration.ts`); `down` keeps the first link per Actual
  account. `mapAccount` no longer refuses an Actual account in use, and the 409
  `financial-actual-account-already-mapped` is gone; one link per financial
  account per budget stays. ARCHITECTURE_LEDGER L011; FINANCIAL_DATA.md gains
  "Several accounts in one Actual account"; W6.2 plan and ROADMAP record the
  deferral.
- **Checked, no code change:** the plan maps each transaction by its own
  account; loot-core imports with the strict ID check, so rows of two banks
  with the same date and amount stay apart (coordinator test, red with
  `strictIdChecking: false`); a transfer between two such accounts is two rows
  netting zero in one Actual account.
- **Checks:** results in the PR.
- **Remaining:** W1's mapping screen builds on this contract; W6.2 deferred.

### 2026-12-09 — Review nits after several accounts per budget account

- **Workstream/branch:** W2/W6, `claude/many-to-one-nits` (on main
  `a1c2a2e1f`).
- **Changes:** comments only. `links-migration.ts` states that the profiles
  migration now builds the links table without the constraint (same end
  state); `projection.ts` no longer claims an unmapped account has no rows;
  `ownership-migration.ts` drops a stale reason. The release note moves to
  W1's mapping-screen PR, where users can first reach the feature.
- **Checks:** results in the PR.
- **Remaining:** none for W6 unless the user asks.

### 2026-12-09 — W1.1 PR 2: Connections screen with health and Refresh now

- **Workstream/branch:** W1.1, `claude/w1-connections-ui` (on main
  `242f5a299`).
- **Decisions (user):** Hosted Link opens in a new tab; several bank accounts
  may map to one budget account, and the mapping screen is W1's (PR 3b, after
  W6 drops the one-to-one link constraint).
- **Changes:** server `GET /plaid/connections` (institution plus health) and
  `POST /plaid/items/:id/refresh` (queue or join the refresh job); health is
  computed in `src/connectors/health.ts` from the job's status and the Item's
  webhook flag, no new table (ledger L009). loot-core handlers
  `bank-connections-get`, `bank-connection-link`, `-link-complete`,
  `-refresh`, `-remove`; the link token stays out of the screen. Bank Sync
  (desktop and phone) gets a Connections section per DESIGN.md Source Health.
- **Found while exercising:** a refresh queued after a success read as
  `healthy`, so the screen stopped watching; it is now `refreshing`.
  Browsers may block a tab opened after a request, so the waiting banner also
  links to the sign-in page.
- **Checks:** results in the PR. Sandbox run on a local server with a
  throwaway account: one Sandbox Item seeded by token exchange (no Hosted
  Link typing), Refresh now succeeded, then Plaid's Sandbox reset-login made
  the next refresh show `! login expired` with Reconnect. Screenshots in
  `docs/pr-evidence/w1-connections/`.
- **Review:** fresh-context review found three blocking client bugs, all
  fixed with tests that fail without the fix: Refresh now and Disconnect
  errors were wiped by the next list read; a failed request or leaving the
  page ended the Link wait and lost the linked bank (now kept polling and
  resumed from local storage); a failed list read showed "No banks connected
  yet". Also fixed: reason codes shown to people, exiting Plaid Link now ends
  the wait (`plaid-link-exited`), `PENDING_EXPIRATION` reads as "expires
  soon" instead of "expired" (Item status `expiring`), no Refresh now or
  6-hour claim without background jobs, wrapping actions and 40px targets on
  phone, out-of-order list reads, the server's English message replaced by
  the app's words, the wait deadline taken from Plaid's expiration. Left:
  `openURLInBrowser` opens without `noopener` (shared helper, not this
  change), `formatAge` units are not translated.
- **Coordinator review (at 8c5a440b5), fixed with tests that fail without
  each fix (mutation-checked):** the stored Link wait is now keyed by server,
  signed-in account and budget, checked before resuming, and cleared on
  sign-out (it was one global key, so the next person on a shared browser
  saw and could finish the previous person's sign-in). `reconnect` (Plaid
  has no Item, or the token is invalid) now starts a new connection and
  removes the dead Item once it completes; update mode falls back to that on
  409 `plaid-item-needs-new-link`, and Disconnect removes an Item Plaid no
  longer has. Plaid's docs say revoked Items can be repaired in update mode,
  so `reauthorize` keeps it. Also: completion retries back off and stop after
  five failures; an ended session keeps the wait; the sign-in tab opens
  inside the click; `stale` health after two missed intervals; the consent
  expiry drives `reauthorize_soon` without webhooks; translated ages; the
  interval comes from the server; no Refresh now while a sign-in is needed;
  list polling stops after ten minutes; `/connections` is ordered. Not
  migrated: Items marked `attention_required` by an old `PENDING_EXPIRATION`
  webhook (documented in PLAID.md).
- **Remaining:** PR 3a (per-account freshness, include/ignore), PR 3b
  (many-to-one mapping screen, on W6 PR #25, with W6's release note), a real
  connection the user authorizes, and a real Hosted Link round trip (Sandbox
  Items here were seeded by token exchange).

## 2026-12-09 — W1.1 PR 2 follow-up (`claude/w1-connections-followup`)

- **Scope:** the coordinator's follow-ups after #27 merged.
- **Changes:** the `signOut` thunk takes `{ explicit }`. Only the Sign out
  menu item and leaving the server clear pending bank sign-ins, so token
  expiry no longer erases a wait (the previous claim that it kept them was
  false). `loggedIn` clears every other account's waits. The waits are
  cleared before the server call. "Open bank sign-in" opens without an
  opener. Removing an Item whose stored token opens but is not a token
  drops the local row and its schedule without calling Plaid (Disconnect,
  and replace-on-reconnect for a token that became unusable after the new
  link started, failed forever). A token that does not open is kept, with
  409 `plaid-token-unreadable`, because a wrong server key looks the same
  (review finding). `loggedIn` reads the user without `unwrap`, so a failed
  read still loads the file list. A wait stopped or finished before the
  scope loads also forgets an earlier stored one. A sign-in started before
  the scope loads is stored once it arrives. "Expires soon" leads the hint
  over "stale".
- **Checks:** typecheck and lint clean; `yarn test` 0 failed. Each new test
  failed before its fix.
- **Remaining:** PR 3b (the many-to-one mapping screen).

## 2026-12-09 — W1.1 PR 3b: account mapping screen (`claude/w1-account-mapping`)

- **Scope:** the many-to-one mapping screen, stacked on #28, with the
  coordinator's three decisions (unmap route, `connections` on accounts,
  new budget accounts at 0) and W6's release note.
- **Changes:** `POST /financial/accounts/:id/unmap` deletes this budget's
  account link and that account's transaction links in one transaction;
  imported rows stay. Re-mapping links those rows by import ID instead of
  adding copies (ARCHITECTURE_LEDGER L012). Accounts list
  `{provider, connectionId}` pairs. loot-core adds `financial-account-unmap`
  and `financial-account-map-new` (creates the zero-balance account only after
  the server maps it; not undoable). Bank Sync shows an Accounts disclosure
  per connection, opened after a new connection, with a picker, start date,
  shared-account note and the zero-balance note.
- **Checks:** typecheck and lint clean; `yarn test` 0 failed (sync-server
  1124, web 1464, core 1484). Removing the transaction-link delete fails the
  re-map test. Exercised on the local Sandbox server: two bank accounts into
  one budget account, a new account, Don't import, and mapping again.
- **Review:** a fresh-context review said "fix first". Fixed: the docs
  claimed unmapped rows never follow the bank again, but re-mapping takes
  them back where they sit (docs corrected, four coordinator tests on a real
  budget); a half-typed or cleared date on a mapped account switched it to
  all history on blur (now an explicit button); a failed move after unmapping
  now restores the previous mapping; a failed local create after map-new
  unmaps again; saves are tracked per row; the list reloads when a
  connection refreshes. Documented, not changed: closing the old account
  deletes its rows, so their history does not move. Not done: investment and
  loan accounts created from the screen are on-budget.
- **Remaining:** a live bank sync after re-mapping (the Sandbox Item's login
  had expired), PR 3a (per-account freshness), a real connection the user
  authorizes.

## 2026-12-09 — W1.1 PR 3b coordinator review (`claude/w1-account-mapping`)

- **Scope:** the coordinator's three blockers on #29 and its nits.
- **Changes:**
  - **S1:** a re-map never deletes kept rows. Mapping an account into a budget where it had no link marks the removals already recorded (`removal_excluded`, a new migration). The projection lists no removal of an unlinked transaction before the start date. Docs and L012 are updated, and the coordinator test that pinned the old behaviour is removed.
  - **S2:** a rejected request is now an error, the restore path runs, and the row is freed in `finally`.
  - **S3:** a new mapping starts 90 days back. Importing all history needs "All history" ticked, and an empty date maps nothing.
  - **Nits:**
    - map-new holds a short mutator only for the batched local writes;
    - investment and loan accounts are created off budget;
    - the in-budget count ignores closed accounts;
    - an on-screen note explains re-adoption.
- **Checks:** recorded in the PR. Each new test failed first or under mutation.
- **Re-review (S1 should-fix):** exclusion marked removals still pending from
  before an unmap, so a move or restore left phantom rows. Unmapping now keeps
  the links of unacknowledged removals, and mapping excludes only removed
  transactions with no link here, reading one account's transactions.
  Router tests for the same-account restore and the move failed first.

## 2026-12-09 — W1.1 PR 3b follow-up: restored transactions (`claude/w1-mapping-restore-fix`)

- **Scope:** the coordinator's post-merge finding on #29 (S1 regression),
  decision D1, and notes N1/N2.
- **Changes:** a transaction the source restores drops its links in budgets
  where its account is unmapped, so a removal recorded afterwards while
  unmapped is excluded at the next mapping. Unmapping no longer keeps
  excluded links (N2). D1 and the interrupted-sync limit (N1) are documented
  in FINANCIAL_DATA.md and L012.
- **Checks:** router tests for both variants failed first; removing the
  restore delete fails variant (a) again. Guards pin that a restore and
  re-removal while mapped still deletes, and that a pending removal before
  the new start date still applies.

## 2026-12-09 — W1.1 roadmap status (`claude/w1-1-roadmap-status`)

- **Scope:** record W1.1 as closed by the coordinator, with acceptance
  evidence and what remains unverified, in ROADMAP.md.
- **Changes:** docs only. Unverified: a live Hosted Link round trip, live
  webhooks, a live sync after a re-map, and a real connection. Not done:
  per-account freshness and include/ignore (PR 3a).
- **Checks:** lint (formatting) only; no code changed.

## 2026-12-11 — W1.2 PR 1: investments coverage check (`claude/w1-2-fidelity`)

- **Scope:** the first W1.2 Fidelity slice. The coordinator approved plan
  decisions D1, D2, D4 and D5; D3 (billing) waits on the user.
- **Changes:** `plaid/coverage.ts` reports what a Plaid Investments Item
  returns, as counts, booleans and dates only. `plaid:check-investments` runs
  it on a disposable Sandbox Item and refuses Production.
  `PLAID_OPTIONAL_PRODUCTS` is unchanged.
- **Checks:** 21 coverage tests pass. Each of these changes fails a test:
  - removing the retry;
  - removing the negative-quantity or short-tax-lot rule;
  - removing either reset of the collected activity;
  - removing the empty-page stop.

  Live Sandbox run done (results in PLAID.md).

- **Review:** a fresh-context review found nothing blocking. All four
  should-fix findings and most nits were fixed:
  - free-text keys now print as `other`;
  - activity resets between tries are tested;
  - the short tax-lot rule is tested;
  - the empty-page stop is tested, and reads are capped at 100 pages;
  - 29 February is handled, and history is never negative;
  - `--user` must name a user.

  Deferred to the Production report: a longer retry budget, and retrying
  holdings.

- **Remaining:** canonical portfolio ingestion (PR 2), activity refresh and
  backfill (PR 3), unsupported accounts (PR 4), and the Production report on
  the user's Fidelity Item.

## 2026-12-11 — W5 milestones rewritten from the approved plan (`claude/w5-roadmap-milestones`)

- **Scope:** replace the three W5 milestones in ROADMAP.md with W5.1–W5.7 from
  the plan the user approved on 2026-12-08 (linked from the W5 section). Earlier
  PR #13 added only the pointer to that plan.
- **Changes:** docs only. Each milestone carries scope, acceptance and
  dependencies in short form; the doc keeps the detail and the open questions
  Q1–Q14. Dependencies now name W6.1 profile ownership (built as W6.1b) and the
  W8.1 job framework (built; W5's jobs still to register). Gates: G2 needs
  W5.1–5.2, G3 needs W5.3–5.7.
- **Decisions:** no product code; the open questions keep their proposed
  defaults until the user answers them.
- **Checks:** formatting (`oxfmt`) only; no code changed.
- **Coordinator follow-up:** merged main (W1.2 PR 1). W5.1 is split into the
  ingest half, in progress under W1.2, and the overview half (valuation,
  reconciliation, screens). Recorded the 2026-12-11 billing decision in W1 and
  W5: Investments and Liabilities through `additional_consented_products`,
  investment activity calls approved.
- **Remaining:** W5.1's overview half follows W1.2's ingest; real-data reliance
  waits on W1.2's Production and Fidelity access steps.

## 2026-12-11 — Auth-first flow (`ai/auth-first-flow`)

- **Scope:** the user's request, relayed by the coordinator: opening the app
  shows Sign up or Log in, never the welcome, demo or server-choice screens,
  and signing in goes straight into a budget.
- **Changes:**
  - The account home (`AccountHome.tsx`, pure choice in
    `accountHomeChoice.ts`) makes "My budget" for an empty account, opens a
    single budget, and lists several; once per sign-in, so "Switch file"
    shows the list. `createBudget` takes a `budgetName`.
  - Local mode (welcome screen, demo, import, server choice) is automatic in
    Playwright and in a dev build only after `/dev/local`; `/dev/server`
    clears it. A browser left in local mode is pointed back at the server.
    The dev error screen names `yarn start:server-dev` and `/dev/local`.
  - Log in no longer redirects to Sign up on a server that needs its operator.
  - USER_ACCOUNTS.md decisions 8 and 11 and milestone 6, AGENTS.md, the
    desktop-client guide and the PR rules say how agents reach demo data.
- **Review (fresh context):** "Switch file" reopened the budget in a new tab,
  and coming back online could open one under the person. Fixed with a
  one-shot auto-open flag set by Log in and Sign up; a load failure shows the
  list. The new-tab e2e step failed on the pre-fix build.
- **Coordinator review:** a server list that failed to load no longer reads
  as "no budgets" (it made a duplicate "My budget"); the auto-open flag is
  used up even when listing fails; Playwright's user agent unlocks local mode
  only in dev or test builds. Decision 8 notes the planned removal of the
  no-server fallback outside Playwright.
- **Checks:** recorded in the PR. The new unit tests failed first; the
  accounts e2e passed against a local server.

## 2026-12-11 — W1.2: consent-only Investments and Liabilities (`claude/w1-2-consented-products`)

- **Scope:** the user's billing decision D3 for W1.2, relayed by the
  coordinator.
- **Changes:**
  - `PLAID_OPTIONAL_PRODUCTS` defaults to empty, and the new
    `PLAID_CONSENTED_PRODUCTS` defaults to `investments,liabilities`. A default
    Link sends them as `additional_consented_products`, so the user consents at
    Link and is billed only on first call.
  - The connector counts consented products as configured, so a brokerage Link
    still refreshes holdings. A default-Link Item still collects only what it
    was initialized with.
  - `.env.plaid.example` changed, and PLAID.md has a "Products and billing"
    section: the decision, a migration note, and what "Add investments" needs.
- **Checks:** Plaid tests written first and failing (5), then passing.
  Dropping consented products from the connector fails the brokerage-Link
  test.
- **Review:** a fresh-context review found nothing blocking.
  - Should-fix 1: the manual snapshot and investment-activity routes accepted
    a consented product, so a call would start billing that the refresh never
    used. Fixed: they refuse with 409 `plaid-product-not-initialized` when
    the Item's metadata lacks the product (`plaid/item-products.ts`, shared
    with the connector).
  - Should-fix 2: update mode with a `product` is refused (400), and the
    update-mode test asserts no product fields.
  - Nits fixed: config entries are trimmed, and the explicit-overlap and
    `/status` tests were added. Disabling the guard fails four tests.
- **Coordinator review (eced72366):**
  - Auth and Identity snapshots were not guarded, so
    `PLAID_CONSENTED_PRODUCTS=auth` followed by `/snapshot/auth` would bill
    Auth. Every snapshot product is now guarded; new tests failed first.
  - Added a release note.
  - PLAID.md now says PR 4 needs its own add-product path that re-reads the
    Item.
  - The connector's "default Link" case passed before this change: it is a
    guard, not proof.
- **Commits:** e6b535876 (rebased to 592b7b2a3), eced72366, plus the
  coordinator-review fixes.
- **Remaining:** the user's own `.env.plaid` still lists both as optional (old
  behavior) until edited. "Add investments" (W1.2 PR 4) is documented, not
  built.

## 2026-12-11 — W1.2 PR 2a: portfolio model (`claude/w1-2-portfolio-ingest`)

- **Scope:** the ingest half of W5.1, part 1 (plan decision D1). The Plaid
  adapter is part 2.
- **Changes:**
  - `SourceBatch` gains optional `securities`, `holdings` (a full position
    set per account) and `activity` (a partial window).
  - Exact `Quantity` and `Price` types (scale 0–18), with exact
    decimal parsing that accepts exponent form.
  - `financial/portfolio/` (models, numbers, schema, repository, service),
    owned by the profile and sealed.
  - Migration `1797148800000-financial-portfolio`.
  - Shared validation helpers moved to `financial/validation.ts`.
  - Docs: FINANCIAL_DATA.md "Portfolio" and ARCHITECTURE_LEDGER L013.
- **Decisions:**
  - A bad position rejects its account's whole snapshot.
  - Identical content is unchanged at any version; snapshots record first and
    latest confirming batch.
  - Holdings only for `investment` accounts. Cash transactions there stay
    refused.
  - No HTTP route yet.
- **Checks:**
  - Tests written first and failing, then passing.
  - Mutations each fail a test: removing the position sort, the lot sort, the
    snapshot confirmation, the activity confirmation, the negative-quantity
    rule, the duplicate-position rule, the duplicate-holdings rule, the window
    rule and the account-type rule; ordering by receipt time.
  - The real migration chain (the test global setup) creates all five tables.
- **Review:** a fresh-context review found nothing blocking.
  - Fixed: the latest snapshot follows the version, not the receipt time;
    snapshots expose `confirmedVersion` and `confirmedAt`; a duplicate account
    listing rejects every copy; exponent notation is parsed; tax-lot order
    and sign; stale securities counted; activity reports its latest version;
    malformed shapes are rejections, not server errors.
  - Scale caps: the W5 plan's 9 (quantity) and 10 (price) were raised to 18
    for both on the coordinator's decision (2026-12-11), with tests at 18 and
    19 decimals. Option,
    vesting and price-time fields are left to the adapter PR. No test makes a
    record fail after a write, because no rejection path writes first.
- **Coordinator review (2251420ce):**
  - Snapshot reads mixed sources. History is now grouped per source, and
    `latestHoldings` takes the source read most recently.
  - The activity upsert now moves `account_id`.
  - A `null` record and a missing activity window are now rejections or a
    named batch failure, not TypeErrors.
  - Quantities and prices are normalized to their smallest scale before
    digest and storage, and the length cap ignores the sign.
  - The tests failed first (7).
  - Scale caps raised to 18 (0b32d91a1).
- **Remaining:** the Plaid adapter (PR 2b; no float arithmetic before parsing,
  per the coordinator), activity refresh and backfill (PR 3), unsupported
  accounts (PR 4).

## 2026-12-11 — W3.1 Review Queue in the app (`claude/kind-swirles-cbe3a3`)

- **Scope:** bring the CLI review queue into the app, useful without AI:
  keyboard-first categorize, bulk edit, splits, correction suggestions, undo.
- **Changes and decisions:**
  - The review engine moved from the CLI to
    `loot-core/src/shared/categorization/` (pure SHA-256 so CLI fingerprints
    stay valid); the CLI re-exports it (L014).
  - `loot-core/src/server/categorization/` adds an app ledger over on-budget
    uncategorized transactions, per-person feedback stored in the budget folder
    (not uploaded), and `categorization-*` handlers. Batches and splits undo as
    one; the review queue has its own undo, not the app's undo stack.
  - Explicit choices always win: approving with a category records no
    suggestion, and a category set elsewhere is never replaced.
  - `/review` screen in `desktop-client/src/components/review/`, in the top bar
    and the phone More page; phone keeps the tab bar on `/review`.
- **Checks:** recorded in the PR (typecheck, lint, `yarn test`, demo-budget run
  at desktop and phone widths).
- **Remaining:** local-model suggestions in the app, shared or synced
  feedback, a Titlebar link to `/review`, real-model accuracy testing.
- **Coordinator review fixes:**
  - Undo and Cmd+Z reach only batches made on this visit to the page.
  - The start-page fallback skips Review, so no existing start page changes.
  - Approving a row categorized elsewhere reports `already-categorized`.
  - Split parts must share the sign of the whole.
  - Queue keys act only while the list itself has focus.
  - An explicit pick never credits a suggestion.
  - Tests now cover closed accounts, transfers and split parents.
  - The cross-device last-writer-wins limit is documented.

## 2026-12-11 — W2.2 PR 1: bank balances and opening rows (`claude/w2-2-balances`)

- **Scope:** the W2.2 plan (`plans/w2-2-reconciliation.md`, approved by the
  user with D1–D4 as recommended) and its first PR.
- **Changes:** source batches carry an optional account balance; the Plaid
  adapter reads `balances.current` (negated for cards and loans, none for
  investment and brokerage accounts). `financial_account_balances` keeps the
  latest per account and source (migration `1797150000000`). The plan adds
  `openings` and `balances`, optional in `LedgerPlan`. The coordinator writes
  each opening as a Starting Balance row that follows the bank until
  reconciled, skips accounts with rows of the user's own and accounts another
  device has synced, never acknowledges it, and returns a balance check per
  budget account. The sync notice counts an opening change. Mapping-screen
  copy updated. L015 records the design.
- **Checks:** typecheck and lint clean; `yarn test` results are in the PR.
  New tests failed before the change. The two-device guard's coordinator test
  fails with the guard removed, and the notification test fails on the old
  `syncNotifications.ts`.
- **Review:** a fresh-context review found the two-device duplicate opening
  (fixed), brokerage accounts read as cash (fixed), an as-of time later than
  the cached balance (documented), transfer counterparts counting as own
  history and stale balances after a connection is removed (documented as
  known limits), and the missing ledger entry (this one).
- **Notes:** Vitest's module cache kept the old migration list after a new
  migration file was added; `vitest --clearCache` fixed it.
- **Remaining:** no screenshots (the mapping screen needs a linked Plaid
  connection); showing the balance check (PR 2); transfer matching (PRs 3–4).

## 2026-12-11 — W2.2 PR 1 coordinator review (`claude/w2-2-balances`)

- **Scope:** the coordinator's must-fix and three doc notes on #36.
- **Changes:** opening rows are acknowledged like bank rows. The
  acknowledgement takes an optional `openings` list, stored in
  `financial_account_links.opening_transaction_id` (unique per budget, same
  migration as the balances), and the plan's opening carries it. A device
  lacking the acknowledged row holds the opening `missing-row` instead of
  writing a second, including for accounts with no bank rows. Pass 2 now
  decides openings with pass 1's inputs, so a held opening is reported once.
  Docs: the D1 window where a posted transaction is in Plaid's balance but not
  yet delivered, hand edits put back at the next sync (noted for PR 2), and a
  remapped account's opening staying in the old account (with a test).
- **Checks:** recorded in the PR. The no-bank-rows coordinator test and the
  store and route tests failed before the change.
- **Second review:** an opening's acknowledged row is now preferred to any
  other row with the opening's import ID (two devices that both wrote one
  before acknowledgement); the `mapping-conflict` reason for openings is gone,
  and a copy holding only the other row reports `duplicate-rows`. The remap
  test now asserts that the plan after the move carries no row ID, as the real
  server drops it on unmap, and that the row is acknowledged again. The new
  opening tests failed before the change.

## 2026-12-11 — W1.2 PR 2b: Plaid portfolio adapter (`claude/w1-2-plaid-portfolio`)

- **Scope:** the Plaid half of the W5.1 ingest. It builds on #38.
- **Changes:**
  - `plaid/normalize.ts`: `plaidSecurity`, `plaidPosition`, `plaidActivity`,
    `exactMoney` and `isShortHolding`.
  - `plaid/source.ts` sends securities, covered accounts' holdings and
    activity in the batch.
  - A new record kind `investment_account` (the accounts a holdings read
    covered). Short holdings get their own record ID.
  - The holdings snapshot and the activity read ingest afterwards, and the
    connector reports a failure.
- **Decisions:**
  - No float arithmetic: numbers go through `String()` into the exact parsers,
    and signs flip on the integer.
  - Portfolio money keeps sub-cent digits (scale up to 12).
  - A lot without a quantity drops the position's lots, not the account's
    snapshot.
  - The activity window is the span of stored rows until PR 3 records the real
    one.
  - An unknown activity type becomes `other`.
- **Checks:**
  - Adapter tests written first and failing (14).
  - Mutations each fail a test: not storing covered accounts, no short key,
    no ingestion after the activity read, no connector report, no sign flip,
    sending uncovered accounts, sending partial holdings, rounding money.
  - Live Sandbox `ins_109508` (throwaway script, counts only, Item removed):
    - all three ingestions ok;
    - 14 accounts, 2 investment accounts with snapshots, 13 positions with
      quantity scales up to 8 and value scales up to 5;
    - 13 securities and 1,169 activity records (buy 438, sell 366, cash 292,
      fee 73);
    - no rejections, and the replay was unchanged.
- **Review fixes** (fresh-context review, nothing blocking):
  - A computed value or cost basis that has a float artifact is now null,
    and the position is kept.
  - An unreadable close price is now null, and the security is kept.
  - Securities are added and never replaced, so activity keeps them.
  - A repeated holding gets its own ID, so the account is rejected rather
    than keeping one copy.
  - Tax lots may leave out fields or be null.
  - Each fix had a test that failed before it.
- **Coordinator fixes:**
  - Covered accounts are never replaced. An account a read leaves out, and
    every account after `NO_INVESTMENT_ACCOUNTS`, gets an empty snapshot,
    since the clear now ingests and the connector reports it.
  - Money takes at most currency scale + 4 digits and 15 significant digits.
    An activity amount or fee with noise rejects that record; a holding value
    with noise is null.
  - An activity record with a malformed date is rejected on its own, instead
    of failing the Item's batch.
  - Tests failed first, and the mutations (no rule, no cap, no clear
    ingestion or report, covered accounts replaced, no date check) each fail
    one.
  - `investmentTransactions` taking no abort signal is left for PR 3.
- **Remaining:** PR 3 (trailing activity re-read with real windows, backfill
  job, refresh calls activity), PR 4 (unsupported accounts, "Add
  investments").

## 2026-12-11 — W2.2 PR 2: the balance check on screen (`claude/w2-2-balance-check`)

- **Scope:** PR 2 of `plans/w2-2-reconciliation.md`: show the balance check and
  offer "Add an adjustment" (D2), with the D1 text about the Starting Balance.
- **Changes:** each sync keeps every account's bank balance in the budget
  (synced preference `bank-balance-<account>` and `balance_current`), clears
  unmapped accounts, and leaves both alone for a server that sends no
  balances (`financial-sync/bank-balance.ts`). Handler
  `financial-balance-check` sets it against the budget as it is now and says
  whether a Big Money Starting Balance still follows the bank. The desktop
  account header and the phone account page (under the balance) show the
  check; "Add an adjustment" is Actual's reconciliation transaction and is
  offered only where no Starting Balance follows. Docs: FINANCIAL_DATA.md,
  ARCHITECTURE_LEDGER L015, ROADMAP progress, release note.
- **Review (fresh context):** nothing must-fix. Fixed: reload only on changes
  to transactions, preferences or accounts; never show the previous account's
  check after switching; no double adjustment from quick clicks (seen in the
  browser before the fix: three clicks added three rows); hide the check while
  reconciling on desktop, as on phone. Left: translated pieces joined into one
  sentence; closed accounts are not filtered (the server sends none).
- **Checks:** recorded in the PR; the loot-core tests failed before the save
  was wired into the sync.
- **Remaining:** transfer matching (PR 3) and its review list (PR 4).
- **Coordinator review (2026-12-12):** an account whose Starting Balance is on
  its way from another device (held `missing-row` or `duplicate-rows`) is kept
  as waiting, shows "Waiting for another device" and offers no adjustment,
  which would otherwise stay wrong for good. Map, map-new and unmap forget the
  kept check and `balance_current` of the accounts involved. Failed
  adjustments raise an error notice; the click guard is keyed on difference
  and as-of. Every unavailable reason is listed; `role="status"` is on the
  status line. New tests (waiting, mapping changes, one click, negative card
  balance) failed before their change.

## 2026-12-11 — W1.2 PR 3a: investment activity refresh and windows (`claude/w1-2-activity-refresh`)

- **Scope:**
  - the server half of W1.2 PR 3;
  - PR 3b holds the backfill job and the "Load history" action (route,
    loot-core handler and UI ship together).
- **Changes:**
  - `plaid/activity-window.ts`: pure window arithmetic.
  - A new record kind `activity_window` (the covered span).
  - `investmentTransactions` takes an abort signal, replaces the stored
    activity of its dates, and records the window.
  - `refreshActivity` and the connector read a trailing month once a day
    after holdings. `PRODUCT_NOT_READY` is skipped as `not_ready`.
  - The source sends activity only within the recorded window.
  - The portfolio flags missing activity (`missing_version` and
    `missing_at`, added by a migration that checks first).
- **Decisions:**
  - Missing activity is flagged, never deleted, and only a later read
    clears it.
  - A rejected record is never missing.
  - Items read before PR 3 send no activity until a window is recorded.
- **Checks:**
  - Tests were written first and failed (19).
  - Mutations each fail a test: daily gate, overlap with the span, history
    cap, window joins, mirror removal, SDK signal, window filter, rejected
    held, version guard, late read, changed-record clear, `not_ready`.
  - The migration has round-trip tests.
  - Live Sandbox `ins_109508` (throwaway, counts only, Item removed): the
    results are recorded in the roadmap.
- **Review fixes** (fresh-context review, nothing blocking). Each has a test
  that failed first:
  - Activity is read after the other products, so a failing read cannot
    stop liabilities.
  - A paged read whose totals change, or whose returned count differs from
    the total, stores nothing (`plaid-pagination-unstable`).
  - Only the daily read sets `readAt`.
  - A read that is not due is skipped as `not_due`.
  - A malformed row dated outside the window is not sent.
  - `activity-window.test.ts` unit-tests the window arithmetic.
  - The re-dated-record limit is documented in PLAID.md.
- **Coordinator fixes.** Each has a test that failed first, and a mutation
  of each fails one:
  - Absence counts as removal only in the last 30 days, 2 days past the
    read's start, so aged-out history and re-dated records are not flagged.
  - A failed activity read is skipped as `failed` instead of failing the
    job, unless it is a cancel or a repair error.
  - The manual end date is clamped to today. Plaid Sandbox accepts a future
    `end_date`, checked with a throwaway probe that printed codes only.
  - The daily decision is made inside the Item's lock.
- **Remaining:**
  - PR 3b: backfill job, "Load history", progress.
  - PR 4: unsupported accounts, "Add investments".

## 2026-12-12 — W1.2 PR 3b: load investment history (`claude/w1-2-history-backfill`)

- **Scope:** the explicit history backfill and the "Load history" action on
  Bank Sync's Connections section (sync server, loot-core, desktop client).
- **Changes:**
  - The pure `backfillRead` and `historyTarget` (activity-window.ts) give the
    next 180-day chunk, newest first, back to today−730.
  - `service.backfillActivity` reads one chunk under the Item lock as a
    manual read, and `service.activityHistory` reports `{from, target}`.
  - New job `plaid.activity-backfill` (plaid/backfill.ts), registered in
    background-jobs.ts. It loops chunks, and errors go through the
    connector's `classify` and refresh's now-exported `toJobError`.
  - Route `POST /plaid/items/:id/history`. Removing an Item cancels a load.
    `GET /plaid/connections` adds `history`.
  - loot-core handler `bank-connection-load-history` and the
    `BankConnectionHistory` type. The Connections row shows "Investment
    activity since <month>" and Load history, and polls while loading.
- **Decisions:**
  - The covered window is the only progress state, so there is no new
    table.
  - A load never moves `readAt`, so the daily read still runs.
  - The button is hidden without background jobs or while sign-in is needed.
- **Checks:**
  - Tests were written first and failed.
  - These mutations each fail a test: polling while loading, button while
    loading, load counts as the daily read, one chunk only, no cancel on
    delete, failed shown as incomplete, route skips the product check, no
    signal to the load.
  - Local Sandbox server with a throwaway test account and a seeded Sandbox
    Item (token exchange, no Hosted Link typing): Load history went from
    "since Nov 2026" through "Loading" to "since Dec 2024" in about 5 s.
    Screenshots are in `docs/pr-evidence/w1-history-load/`.
  - A fresh-context review found nothing blocking. Its should-fixes are
    fixed with tests: no button without jobs or while sign-in is needed, the
    copy for a refused load, and these ledgers. Nits fixed: separate cancel
    calls, a stalled load classed as configuration, an Intl fallback, and a
    frozen clock in the tests, plus a cancellation test.
- **Remaining:**
  - PR 4: unsupported investment accounts and "Add investments".
  - A failed load does not say why; the job's error is not passed through.

## 2026-12-12 — W2.2 PR 3: transfer matching (`claude/w2-2-transfers`)

- **Scope:** PR 3 of `plans/w2-2-reconciliation.md` on `claude/w2-2-transfers`:
  match transfers on the server, list them in the plan, link and unlink them
  in the budget. D5 is the recommended 5 days (the user was not asked).
- **Changes:** `sync-server/src/financial/transfers/` (models, schema and
  migration `1797240000000-financial-transfers`, repository, pure detection
  and plan projection, service) runs after each ingestion; the plan carries
  `transfers` and `unlinks`, and the acknowledgement `transfers` reports. The
  Plaid adapter passes Plaid's transfer and card-payment categories as
  `transferHint`. In loot-core, `financial-sync/transfers.ts` undoes links
  that no longer stand, notices links the user undid, and links new ones as
  "Make transfer" does; `link-record.ts` keeps each link's record; Actual's
  transfer hooks keep bank rows. Docs: FINANCIAL_DATA.md (Transfers),
  ARCHITECTURE_LEDGER L016, ROADMAP, release note.
- **Decisions:** writes skip Actual's transfer hooks (they delete the other
  row); each link the budget makes is recorded as a synced preference
  (`transfer-link-<match>`, the revision), so a device that is behind waits
  and a hand-made transfer is never undone.
- **Review (fresh context):** five findings, all fixed with tests that failed
  before: bank updates on a linked row copied onto the other bank row, and a
  lost link report left a dissolved link in place (now updates skip Actual's
  hooks and unlinks are listed until each budget reports them); the undo
  cleared a transfer the user had made with another row; an unlink never
  restored the bank row Actual deleted; and the first design read Actual's
  change history, which a sync reset empties and which ignores revisions.
- **Coordinator review:** six findings and four nits, all fixed except where
  noted, with tests that failed before: a signal on one side linked a
  repayment with a card charge (both sides or the other account's name now,
  and `transferHint: false` vetoes); automatic links are checked again; a row
  the user unlinked is only proposed; the wait for another device's link ends
  after two days; Actual's hooks keep a bank row when one side is undone,
  deleted or moved, and unlinking gives back the payee and category from
  before. Nits: phantom unlink counts fixed; a report for a vanished match is
  skipped; detection cost noted. Link records cannot be deleted (synced
  preferences have no tombstone), so an undone one is set to null.
- **Coordinator review 2:** an unlink no longer times out (a late link
  would stay with its category cleared); a row linked to a bank row has its
  category cleared as in any transfer, and a change to its amount undoes the
  transfer; opening rows are not bank rows to the hooks; proposals are ranked
  afresh. New tests failed before (3 app, 1 detection); a guard test checks
  that ordinary transfers still mirror amount, notes and account.
- **Mistake caught:** the first review commit (e4866c892) cut the doc from
  the wrong "Known limits:", deleting the Transfers section and the opening
  balance limits from FINANCIAL_DATA.md; both are restored.
- **Checks:** recorded in the PR. Mutation checks: the scoping test fails
  without the budget check.
- **Remaining:** the review list for proposed transfers, rejecting and
  linking by hand, and D4 (PR 4).

## 2026-12-12 — W1.2 PR 4: unsupported accounts and Add investments (`claude/w1-2-unsupported-investments`)

- **Scope:** Bank Sync's connections and accounts panel (sync server,
  loot-core, desktop client), plus the review nits from #43.
- **Changes:**
  - `service.addInvestments` makes one holdings read, then re-reads and
    stores the Item under its lock. Plaid's consent and unsupported codes
    become `plaid-consent-required` and `plaid-product-not-supported`.
  - `service.investmentsState` returns `collected`, `can_add` (the Item has
    an investment account) or null.
  - Route `POST /plaid/items/:id/investments` queues a refresh. Update mode
    takes a `product` and asks consent for only that one.
  - `GET /plaid/connections` adds `investments` and `history.to`.
  - `/financial/accounts` adds `holdings` (`tracked`, `missing` or null).
  - loot-core handler `bank-connection-add-investments`; `bank-connection-link`
    takes `product`.
  - The row has **Add investments** and, on consent, **Allow investments**.
    That opens update mode, and the app adds again once Link completes. The
    pending link keeps the product.
  - The accounts panel says why an investment account has no holdings.
  - #43 nits:
    - A history load past the 10-minute poll limit is read every 60 s.
    - The line shows a span when `to` lags more than three days.
    - Load history has an accessible name per connection, and the line is a
      polite live region.
    - The cancel test is renamed.
- **Decisions:**
  - Add investments is its own route, so the guard still keeps every other
    read from starting the product's billing.
  - `can_add` needs an investment account on the Item, so the button is not
    offered to a checking-only bank.
  - The accounts list reloads when a connection's `investments` changes, so
    a stale note does not show.
- **Checks:**
  - Tests were written first and failed.
  - These mutations each fail a test: no re-add after consent, consent shown
    as an error, no slow poll, no holdings note, Add shown during sign-in, no
    Item re-read, `can_add` without an investment account, consent code
    unmapped, update mode without consent, holdings never missing.
  - Sandbox probe (codes only, Items removed): a holdings read on a
    Transactions-only Item added Investments to `products`.
  - Local Sandbox server, throwaway account, seeded Transactions-only Item:
    Add investments brought the 401k's holdings and started activity.
    Screenshots are in `docs/pr-evidence/w1-add-investments/`.
  - A fresh-context review found nothing must-fix. Its should-fixes are
    fixed, each with a test that failed first:
    - Adding investments keeps the Item's status (a new `saveMetadata`, not
      `saveItem`).
    - The product is recorded even if `/item/get` fails after the holdings
      read.
    - `holdings` checks for a snapshot with one scoped query, opening none.
    - A failed load says it stopped instead of a span.
    - The profile-scoping test now forces a shared account id.
    - A consent link resumed after a reload adds investments.
  - Nits fixed: Add is disabled while in flight, and Allow has a name per
    connection. The consent line is a live region, and a type guard replaces
    a cast. An Item that already collects reads nothing.
  - Coordinator review of #44, each fix with a test that failed first and a
    mutation it catches:
    - A holdings read that fails after Plaid added the product now asks
      `/item/get`. If that lists Investments, they are recorded and the
      route answers `holdings: 'pending'`.
    - The already-added check runs inside the Item lock (`readSnapshot` is
      the unlocked body of `takeSnapshot`).
    - The in-flight Add state is kept per connection.
    - Left out: keeping the consent prompt across reloads, and remembering
      `plaid-product-not-supported`. Either costs at most one more click,
      and neither starts billing.
- **Remaining:**
  - The consent branch runs only against fixtures, because Sandbox does not
    enforce consent.
  - A failed history load still does not say why.
  - The client works out the server's today from the 730-day target; a
    server-sent flag would be sturdier if the window changes.

## 2026-12-12 — W1.2 acceptance evidence (`claude/w1-2-acceptance`)

- **Scope:** ROADMAP.md only.
- **Changes:**
  - W1.2's progress list is now a status block like W1.1's: the PRs
    delivered (#32, #35, #38, #39, #41, #43, #44), the Sandbox acceptance
    evidence, and what is not verified or not done.
  - W5.1's ingest note says the ingest half was built under W1.2, except the
    off-budget tracking accounts.
- **Decisions:** W1.2 is recorded as engineering done on Sandbox evidence, not
  as complete. Its first clause, validating the user's own Fidelity accounts,
  waits on Production access and a link the user makes.
- **Checks:** `yarn lint:fix` clean. The evidence figures come from the
  merged PRs' recorded checks.
- **Remaining:** real Fidelity validation (needs the user); a failed history
  load still does not say why.

## 2026-12-12 — W1.3 Venmo: design-first plan (`claude/w1-3-venmo-plan`)

- **Scope:** `plans/w1-3-venmo-email.md` only; no code.
- **Changes:** a plan for the Venmo email parser and source adapter, built
  and tested on invented fixture emails, with no Gmail access or real mail.
- **Decisions proposed (awaiting approval):**
  - a pure parser in `src/venmo/`, with the Gmail transport separate;
  - decoded messages as input;
  - an exact sender match;
  - an email-to-observation mapping in which a bank-funded payment nets to
    zero in the wallet, with a transfer leg;
  - Venmo's transaction ID as the identity;
  - provenance without bodies, exact USD amounts, partial coverage, and
    unknown templates rejected.
- **Checks:** `yarn lint:fix` clean.
- **Remaining:** approval of the decisions, then milestones 1–3.

## 2026-12-12 — W1.2: a failed history load says why (`claude/w1-2-history-failure`)

- **Scope:** Bank Sync's history line (sync server, loot-core type, desktop
  client).
- **Changes:**
  - `backfillStatus` replaces `backfillState`, returning the load's state and
    its job error's action.
  - `historyView` (exported for its test) adds `reason`: the action, only for
    a `failed` load, and only when it is one of the connector's actions.
  - The row shows "Loading investment history stopped." followed by a
    sentence for each action.
  - PLAID.md's stale polling limit is replaced by the slow poll from #44.
- **Decisions:** only the action crosses to the client, never the job's code
  or message, nor Plaid's text. An unknown action reads as plain "stopped".
- **Checks:**
  - Tests: a sign-in failure gives `reauthorize`; a later complete load
    gives none; unknown actions and other states give none; each action's
    sentence is shown.
  - Mutations caught: no reason, a reason on every state, an unchecked
    reason, no copy.
  - Local Sandbox server: after a Sandbox login reset on the Tartan Item, a
    history load failed with `reason: "reauthorize"`, and the row said so.
    Screenshots are in `docs/pr-evidence/w1-history-failure/`.
  - A fresh-context review found nothing must-fix. Its should-fixes are
    fixed, each with a test that failed first:
    - A load whose retries ran out (`dead`, no action) gives `wait`, as a
      refresh's health does. Before, the most likely failure read as a bare
      "stopped".
    - A sign-in failure newer than the refresh's last success sets the
      health to `action_needed`, so Reconnect shows and Load history hides.
      A later successful refresh drops that reason.
  - Nits fixed: JSDoc placement, and `reason` typed as
    `BankConnectionAction`.
- **Remaining:** our own stall guard reads as `configuration` ("The server
  is not set up to load it."), which is loose for that case.

## 2026-12-12 — W2.2 PR 4: transfers in the review queue (`claude/w2-2-transfer-review`)

- **Scope:** PR 4 of `plans/w2-2-reconciliation.md` (design in its §9): a
  Transfers section on `/review` with proposals, held links (including
  "waiting for another device"), recent automatic links, D4 pairs inside one
  budget account, and Undo for this visit's decisions.
- **Changes:** server `transfers/projection.ts` `transferReview`, service
  `review` and `decide`, routes `POST /financial/transfers` and
  `/transfers/decide` (link, reject, restore; a stale revision is refused).
  loot-core: `reviewTransfers` gives each entry its state from the budget's
  rows; handlers `financial-transfers-review`, `financial-transfer-decide`
  (applies the plan with no bank refresh) and `financial-transfer-combine`
  (D4). desktop-client: `transferReviewModel`, `useTransferReview`,
  `TransferReviewRow`, `TransferReviewSection`, `transferMessages`. Docs:
  FINANCIAL_DATA.md (The review list), L016, ROADMAP, release note.
- **Decisions made without asking:** transfers sit in the existing review
  queue rather than a screen of their own; automatic links are shown for 30
  days; Delete both asks first (confirm-delete); a combine has no Undo; links
  made by hand between bank rows stay unrecorded.
- **Checks:** recorded in the PR. Fail-first: dropping the 30-day filter,
  deleting before the confirmation, and undoing with the old revision each
  fail a UI test. Exercised on a throwaway local server with fixture bank
  rows seeded through the store (no Plaid calls): link, then Undo, in the
  real app. Screenshots in `docs/pr-evidence/transfer-review/`.
- **Remaining:** recording hand-made links between bank rows; W2.2 card
  settlements and the rest of the plan.
- **Coordinator review of #45:** five findings and the nits, fixed with tests
  that failed first.
  - Undo after "Link anyway" left the rows linked with categories cleared.
    The revision now goes up when the decider changes too, and an automatic
    link whose record saved a category is undone, with categories back.
  - Combine now reads the rows from the server's match. It refuses a pair no
    longer in one account, or with a reconciled or split side, and restores
    the match when the budget change fails.
  - Inside one account, reconciled and split rows hold before Categorize
    both and Delete both are offered.
  - Combine clears Undo.
  - Nits: the 30 days count from the link report (`linkedAt`); each button
    is named with its transfer; focus moves to the next row; one live region
    stays mounted; i18next plurals.
- **Coordinator review 2 of #45:** the undo of "Link anyway" now reports
  `unlinked`, and the server records it for a linked match. Without it, a
  later "Not a transfer" was held as link-on-its-way forever. Combine
  returns `financial-transfer-restore-failed`, logged, when putting the
  match back fails. A pair reconciled since the link keeps it. Each has a
  test that failed first.

## 2026-12-12 — W2.2 acceptance evidence (`claude/w2-2-acceptance`)

- **Scope:** record what W2.2 slice 1 (#36, #40, #42, #45) verified, what
  waits on a real Plaid sync, and what is not done, in ROADMAP.md (W2), as
  W1.2 did in #46. Docs only.
- **Sources:** the four PRs' Testing sections and this ledger's entries.
  No new runs: the evidence is what those PRs recorded.
- **Remaining:** a Sandbox sync for balances and transfers (seeded by token
  exchange); the user's own institutions; the rest of W2.2.

## 2026-12-12 — W1.3 Venmo: email parser and source adapter (`claude/w1-3-venmo-parser`)

- **Scope:** milestones 1–3 of `plans/w1-3-venmo-email.md`. Invented fixtures
  only: no Gmail, no Google Cloud, no real mail.
- **Changes:**
  - `src/venmo/`: `models.ts`, `parse.ts`, `source.ts`, `fixtures.ts`
    (example.com addresses, "Test Person" names).
  - VENMO.md, ARCHITECTURE_LEDGER L017, a ROADMAP W1.3 status block, and a
    row in the sync-server guide.
- **Decisions:**
  - The nine plan decisions, as approved.
  - The coordinator's additions: the report lists the trusted senders and
    the subject of each unknown template.
  - A payment with no stated funding is recorded `unverified`, with a
    warning.
  - Mail that only claims to be Venmo (a "venmo" display name or look-alike
    address) is rejected. Other mail is skipped.
- **Review fixes:** a fresh-context review found 3 must-fixes, all fixed with
  tests.
  - The version came from `Date` headers. Spoofed or older mail could hold it
    up or send it backwards, so later updates were ignored as stale. It now
    comes from a mailbox cursor; this changes plan decision 8.
  - A read whose only mail had a bad date threw.
  - A parser bump would have conflicted with the earlier reading.
  - Should-fixes, also fixed:
    - DKIM `authenticated` is required.
    - Ambiguous subjects and duplicate labelled lines are refused.
    - The field pattern is linear, with size caps.
    - A deterministic tie-break between emails.
    - Merging leg by leg.
    - A family in the external ID.
  - Nits fixed: zero, signed and leading-zero amounts.
  - Recorded as unverified: dating in the sender's offset.
- **Coordinator review fixes (fail-first, 5 more mutations caught):**
  - Fields are read only above the Note, so a note's line break cannot
    supply a Transaction ID (which would overwrite a stored payment) or a
    bank funding.
  - Instant transfers are fee-inclusive: −(X − fee) and −fee.
  - Card-funded funding legs are `unverified`, with a warning.
  - A fee from an earlier email is carried into the newer one.
  - `PARSER_VERSION` is asserted below 100.
  - Documented: one cursor gives one batch. Docs list the fee guesses.
  - 55 tests.
- **Checks:** `src/venmo` has 50 tests passing. 21 deliberate mutations each
  failed a test. The first 12:
  - any sender; spoof skipped; UTC date; loose amount;
  - no funding leg; unstated funding verified; no-ID verified;
  - first email wins; requests as transactions;
  - no subject kept; time-based version; body kept.
  - after the review: DKIM ignored, first template wins, duplicate field
    allowed, zero allowed, no size cap, no family, order tie-break,
    per-group merge, version from date.
- **Remaining:**
  - With the user: Gmail authorization and checking against real mail.
  - Then the Gmail transport, the connector and refresh job, and the Bank
    Sync row.

## 2026-12-12 — W2.2 slice 1 on Plaid Sandbox (`claude/w2-2-sandbox-run`)

- **Scope:** run W2.2 slice 1 against Plaid Sandbox and record the evidence
  in ROADMAP.md (W2). Docs and screenshots only: the run found no bug.
- **How:**
  - A throwaway local server with the Sandbox keys from the server's env
    file, loaded without printing them. The data directory and test account
    were in the session scratchpad, deleted afterwards.
  - One Item seeded by token exchange with Plaid's custom Sandbox user
    (checking, savings, card, 8 invented transactions). A temporary
    uncommitted test file did the exchange and the first `/transactions/sync`.
  - The app was driven in Playwright's Chromium. The desktop app's browser
    pane blocks network requests from shared workers, so the app never
    leaves "Initializing the connection" there.
  - Another session's web dev server held port 3001, so the sync server's
    dev proxy was pointed at 3002 for the run. That edit was reverted, not
    committed.
- **Results:**
  - Mapping and one sync gave 8 transactions and 3 Starting Balances, each
    account matching the bank, and both pairs (savings transfer and card
    payment) linked automatically.
  - Unlink returned both rows to the category queue and held through the
    next sync.
  - Disconnect removed the Item (0 Items left).
  - Screenshots: `docs/pr-evidence/w2-2-sandbox/`.
- **Remaining:**
  - Pending rows and cached-balance age, and transfer timing beyond 1 day,
    need the user's own institutions.
  - The on-screen gaps listed in ROADMAP are unchanged.

## 2026-12-12 — W2.2 slice 2 plan: refunds and reimbursements (`claude/w2-2-refunds-plan`)

- **Scope:** a design-first plan, `plans/w2-2-refunds.md`, status draft. No
  code. It waits for the user's decisions before any building.
- **Proposal:**
  - A server match pairs an inflow with the purchase it pays back, and the
    budget gives the inflow the purchase's category. Nothing else in the
    budget changes.
  - Only a full, unique, same-merchant refund is linked without asking.
    Partial refunds and reimbursements are proposed, or picked with
    "Pays back…".
  - A `counterparty` field is added to observations.
  - Matches get their own tables in `financial/refunds/`, mirroring
    transfers.
- **Remaining:** the seven decisions, then five milestones (one PR each).

## 2026-12-12 — W1.4 PayPal: research and design-first plan (`claude/w1-4-paypal-plan`)

- **Scope:** `plans/w1-4-paypal.md`, plus the ROADMAP evidence line. No code,
  and no PayPal account access.
- **Findings** (public docs only, with sources in the plan):
  - Transaction Search and Balances need a Business account for live
    credentials.
  - Log in with PayPal has no transaction scope.
  - Section 1033 is enjoined and under reconsideration.
  - Plaid has a PayPal subtype, but coverage for this user is unconfirmed.
  - Activity Download CSV works for personal accounts: 7 years, 12 months
    per file, manual.
  - Scam mail sent through PayPal passes DKIM.
- **Decisions proposed (awaiting approval):**
  - Plaid for automatic collection.
  - CSV for backfill and fees, with a date cutoff so each account has one
    source at a time.
  - Only Completed, non-Memo, USD rows; gross and fee legs.
  - Upload from Bank Sync.
  - Receipt emails later.
  - No Business upgrade and no scraping.
- **Checks:** `yarn lint:fix` clean.
- **Remaining:**
  - Milestone 1, with the user: Plaid Production connect, and the CSV
    header row.
  - Then milestones 2–4.

## 2026-12-12 — W2.2 slice 2, milestone 1: counterparty (`claude/w2-2-counterparty`)

- **Scope:** milestone 1 of `plans/w2-2-refunds.md` (approved 2026-12-12).
  Observations name who the money went to or came from.
- **Changes:**
  - `Counterparty` in `financial/models.ts`, validated in
    `financial/service.ts`.
  - Plaid: merchant name and `merchant_entity_id`.
  - Venmo: a payment's person, a refund's merchant.
  - FINANCIAL_DATA.md, VENMO.md, ARCHITECTURE_LEDGER L018.
- **Found:**
  - The Plaid batch version is the Item's revision, so an ingestion with no
    refresh before it would report older rows as version conflicts (held,
    not removed) until the next refresh. Every refresh path applies first,
    so the replay test goes through a refresh. Documented in
    FINANCIAL_DATA.md.
  - Venmo's mail does not tell a business profile from a person.
- **Review fixes (coordinator, 2026-12-12):**
  - Venmo `PARSER_VERSION` 2: without it, re-reading mail at the same
    cursor would hold the rows as version conflicts for good, since no
    refresh raises a Venmo version.
  - No Plaid counterparty on transfers and card payments.
  - One naming rule (`financial/counterparty.ts`): trimmed, spaces
    collapsed, none when blank; Venmo is always `person`; matching ignores
    `kind`.
  - `merchant_entity_id` type-checked in the stored-record guard.
- **Checks:** results in the PR.
  - The new tests failed first.
  - Removing the validation fails its test.
- **Remaining:** milestones 2–5.

## 2026-12-12 — W1.1: per-account freshness, and the history stall reason (`claude/w1-1-account-freshness`)

- **Scope:** W1.1's last not-done item ("PR 3a" per-account freshness), and
  option 4 from the W1 list: the history stall guard's reason.
- **Changes:**
  - Migration `1797250000000-financial-account-seen` adds `seen_version`
    and `seen_at` to `financial_account_sources`, plus a
    `financial_source_versions` table for each connection's newest batch
    (architecture ledger L019).
  - Ingestion marks each account a batch carries, including one it
    rejects, which keeps its date. An older batch changes nothing.
  - Plaid dates an account by its stored record's time (the accounts read),
    not the batch's.
  - `accountList` gives `collections`, one `{ provider, connectionId,
    seenAt, missing }` per connection (`AccountCollection` in loot-core).
  - Bank Sync shows `updated 4m ago` per account, or
    `! not in the last refresh · last seen 3d ago` in warning, and adds
    `· N not in the last refresh` to the row's Accounts summary.
  - The history stall guard throws with no action (it was
    `configuration`, "The server is not set up to load it"), so the row
    says only that loading stopped.
  - Docs: FINANCIAL_DATA.md, PLAID.md and ROADMAP W1.1. Release note.
- **Decisions:**
  - Freshness is the batch that carried the account, not a balance date:
    investment accounts report no cash balance, and a missing balance
    deletes its row.
  - Missing is judged per connection and shown under that connection. A
    fresh-context review found that a combined state showed another
    connection's time.
  - Review fixes: a rejected account no longer reads as dropped; a batch
    with no accounts flags all of them; the date comes from the accounts
    read rather than any later read.
  - Rows from before the migration stay undated rather than guessed.
- **Checks:**
  - Fail-first tests:
    - ingestion: dated by the source's fetch time; left out marks missing;
      an empty batch marks all; a rejected or refused account is not
      missing; a late old batch keeps the newer date; each connection is
      judged on its own; undated rows;
    - Plaid path (`plaid/source.test.ts`): an accounts read that drops one
      account flags only it; a transactions read keeps the accounts read's
      date;
    - schema up, down and up, including a half-applied run;
    - the stall job gives no action;
    - Bank Sync per-account lines and summary.
  - Mutations, each undone afterwards: dropping the per-account time, the
    rejected marking, or the connection version each turned a test red.
    So did picking the first connection's entry in Bank Sync.
  - Sandbox, on a local server: a refresh dated 14 accounts. One account was
    simulated as dropped by lowering its version in the throwaway local
    database, and was flagged. Before/after screenshots at 1280 and 390, in
    Normal and Late.
  - Surprise: a stale Vitest transform cache (`node_modules/.vitest-cache`)
    hid the new migration from `import.meta.glob` in `src/migrations.ts`. The
    router tests then failed with 500s until the cache was cleared.
- **Remaining:** a real Plaid account dropping out has not been seen; it was
  simulated in the local database.

## 2026-12-12 — W2.2 slice 2, milestone 2: refund matching (`claude/w2-2-refund-matching`)

- **Scope:** milestone 2 of `plans/w2-2-refunds.md`: the server matches
  refunds and repayments to purchases. Built on milestone 1 (#54).
- **Changes:**
  - `refundHint` on observations (Plaid names with "refund", "return",
    "credit"; Venmo refunds), validated.
  - `financial/refunds/`: models, pure `detect.ts`, schema and migration
    `1797326400000-financial-refunds`, sealed repository, service,
    projection.
  - Financial service: transfer matching skips rows of linked refunds;
    refund matching skips rows of live transfers. Plan `refunds` and
    `refundUndos`; acknowledgement `refunds`.
  - Routes `/financial/refunds`, `/refunds/decide`, `/refunds/pick`.
  - loot-core ledger-plan types for refunds.
  - FINANCIAL_DATA.md, ARCHITECTURE_LEDGER L020, the plan's Progress and
    Surprises.
- **Found:**
  - Venmo request-settled evidence is not available; reimbursements rest on a
    person counterparty and an exact share (plan, Surprises).
  - After adding the migration, Vitest's transform cache kept the old
    migration list (as the troubleshooting skill says); cleared it.
  - The two ownership-migration tests build their own database and add
    later tables by hand; they now add the refund tables too.
  - Merged the #54 review fixes: Venmo refunds are a `person` and keep
    `refundHint`.
- **Review fixes (coordinator, 2026-12-12):**
  - Linked total never over the purchase: `decide` (link, restore) and
    `pick` answer 409 `financial-refund-over-purchase`. Detection runs again
    after each, dissolving proposals that no longer fit.
  - A purchase revised down takes back the user's newest links until the
    rest fit; those that still fit are proposed again.
  - Automatic links are sticky. Other inflows are candidates only within
    what links leave, so a later credit does not demote an applied refund.
    The link also holds when a second purchase appears (an older test
    changed to match).
  - `refundHint` no longer reads "credit".
- **Checks:** results in the PR. The new tests failed first.
- **Remaining:** milestones 3–5.

## 2026-12-12 — W1.1 follow-ups to per-account freshness (`claude/w1-1-freshness-followups`)

- **Scope:** four follow-ups from the coordinator's review of #56.
- **Changes:**
  - `SourceBatch.accountsComplete` (default true). A batch marked
    incomplete dates the accounts it lists but skips
    `recordSourceVersion`, so it flags nothing.
  - Migration `1797330000000-financial-account-seen-backfill` runs
    `plaid/account-seen-backfill.ts` once. A Plaid account source that is
    still undated, whose Item is held but no longer has the account record,
    gets version 0, and its connection gets a version row (the Item
    revision, at least 1). It skips servers without Plaid tables, and
    removed Items. Its down is a no-op.
  - Bank Sync: a missing account with no date shows
    `! not in the last refresh`. `collectionThrough` accepts an account
    list without `collections`.
  - Docs: FINANCIAL_DATA.md, PLAID.md, architecture ledger L019.
- **Checks:**
  - Fail-first, red before the change:
    - an incomplete batch does not flag (ingestion);
    - the backfill flags only the dropped account, and the next refresh
      keeps it flagged;
    - the undated flag line, and a list without collections
      (`connectionStatus.test.ts`).
  - Mutation: removing the Item check in the backfill turned the
    removed-Item test red.
- **Remaining:** no release note. The #56 note already covers flagged
  accounts.

## 2026-12-12 — W2.2 slice 2, milestone 3: refunds in the budget (`claude/w2-2-refund-apply`)

- **Scope:** milestone 3 of `plans/w2-2-refunds.md`: the budget applies the
  server's refund matches. Built on milestone 2 (#55).
- **Changes:**
  - `loot-core/src/server/financial-sync/refunds.ts`, run by the
    coordinator after transfers. It applies the purchase's category to the
    inflow, mirrors a split purchase onto a full refund (`mirrorLines`,
    rounding like split Distribute), follows a recategorized purchase, and
    holds what it should not touch.
  - Undo gives the category back. Reports go in the acknowledgement's
    `refunds`; the sync result gains `refunds`.
  - A synced `refund-link-<match>` record per match.
  - FINANCIAL_DATA.md (In the budget; the sticky link as a deliberate
    difference from transfers, confirmed by the coordinator), L020 status,
    the plan's Progress and Surprises, and a release note.
- **Checks:** results in the PR.
  - The coordinator tests failed first (9).
  - Reversing the leftover cents' order fails 6 rounding tests; dropping
    the hand-edit check fails its test.
- **Review fixes (coordinator, 2026-12-12):**
  - Mirrored line ids derive from the match and its lines, so two devices
    applying one split converge instead of doubling it. Lines taken away
    and applied again come back as the same rows.
  - Undos, and mirrors whose bank amount changed, run before the bank rows
    are written (`undoRefunds`). A new match on the same inflow sees the
    undo, and the bank's new amount lands instead of being held on the
    split.
  - `off-budget` hold; following stops on an off-budget or transfer
    inflow; a reconciled inflow's undo is held; a user match turning
    automatic over the inflow's category is undone and held `categorized`.
  - The test budget's ids come from a counter, so the two-device test has
    the second budget draw other ids first.
- **Second review (coordinator, 2026-12-12):**
  - Line ids are `refund-<match>-<n>`, not a hash of the lines: devices
    that saw different versions of the purchase still write the same rows.
    Lines past the record's end are removed before following; written-over
    lines keep notes, revived ones are reset.
  - A mirror is taken away for a bank amount only when `decideSync`, run on
    the rows as if unsplit, would write it; a closed account no longer
    churns the mirror every sync.
- **Remaining:** milestones 4–5.

## 2026-12-12 — W1.3: Gmail message decoding (`claude/w1-3-gmail-decoding`)

- **Scope:** W1 option 2, a pure `src/gmail/` decoder on invented message
  resources. There is no OAuth, Google project or real mail.
- **Changes:**
  - `decodeGmailMessage` (`decode.ts`), with `headers.ts` (lookup,
    RFC 2047, dates), `body.ts` (part choice, charset, HTML to text) and
    `authentication.ts` (Gmail's own DKIM verdict).
  - Output matches the `VenmoEmail` shape.
  - Docs: GMAIL.md, VENMO.md, ROADMAP W1.3, the sync-server guide's module
    table, and architecture ledger L021.
- **Decisions:**
  - `format=full` input, trusting Gmail to remove transfer encodings (to
    check on real mail).
  - Only the topmost `Authentication-Results` from `mx.google.com` counts,
    with DKIM aligned on whole labels.
  - Strict charsets: bad bytes reject rather than replace.
- **Review (fresh context):** four must-fix items, all fixed with
  fail-first tests (21 red):
  - a `dkim=pass` forged through a quoted `;` in the echoed envelope
    sender: the header is now tokenized by RFC 8601;
  - duplicate headers read unsigned: they are now rejected;
  - replayed receipts: documented for the connector;
  - quadratic HTML (30 s on 560 KB): now a linear tokenizer, plus a 1 MiB
    cap.
    Also fixed: From parsed once as a single mailbox; `>` in attributes,
    HTML whitespace and hidden elements; offset and year bounds; attached
    messages skipped; two tests that could not fail.
- **Checks:**
  - 60 tests in `src/gmail/decode.test.ts`. The first 39 were red on a
    stub, except the missing-payload case.
  - Four hostile HTML bodies take 24 ms together.
  - Mutations, each turning a test red:
    - trusting the last header;
    - trusting any server;
    - keeping comments, after a test bug was found: the first comment case
      could not fail;
    - not tokenizing quotes or quoted pairs;
    - allowing duplicates or several senders;
    - keeping the `hidden` attribute, quoted `>` or HTML whitespace;
    - any zone offset;
    - suffix matching without a dot;
    - keeping head and script text.
- **Remaining:**
  - fetching, the connector and refresh job;
  - the three real-mail checks listed in GMAIL.md.

## 2026-12-12 — W1.3: Gmail decoding review fixes (`claude/w1-3-gmail-decoding`)

- **Scope:** the coordinator's second security review of #59.
- **Changes:**
  - Authentication-Results is parsed strictly (`method=result`, an
    optional `reason`, property pairs; leftovers fail the header).
    Gmail's single `dmarc=pass` for the From domain is now required.
  - `To` added to the single headers. `recipient` exposes the one To
    address.
  - MIME nesting is capped at 32 (`nested-too-deep`).
  - GMAIL.md: an `INBOX` check is no fix. The delivery-block layout check
    is named, and the risk is accepted until real headers confirm it. Also
    `h=` covering `To`, and `l=`.
  - Architecture entry renumbered to L021 (#58 took L020).
- **Checks:**
  - 15 tests red first, including the coordinator's probe and a variant
    that writes well-formed results with its own DMARC pass.
  - Mutations, each turning a test red:
    - accepting the first of several DMARC results;
    - allowing leftover text;
    - not checking the DMARC domain;
    - not requiring DMARC;
    - allowing a repeated `To`;
    - removing the depth cap.
- **Remaining:**
  - the connector's recipient check;
  - the delivery-block check on real headers;
  - Venmo's `h=` and `l=` on real mail.

## 2026-12-12 — W1: what the user must do next (`claude/w1-user-steps`)

- **Scope:** a docs-only ROADMAP update requested by the coordinator after
  #59, now that the rest of W1 waits on the user.
- **Changes:**
  - ROADMAP W1 lists numbered user steps for W1.2 (Plaid Production and a
    Fidelity link), W1.3 (a Google Cloud project, OAuth in Testing,
    read-only scope) and W1.4 (PayPal through Plaid, and a CSV header row),
    each with what it unblocks. No secrets; answers as yes/no, counts,
    dates and column names.
  - Moved the Gmail decoding line in W1.3 from "Waiting on the user" to
    "Done".
- **Checks:** `yarn lint:fix` clean. No code changed.
- **Remaining:** everything in W1.2–W1.4 waits on those steps.

## 2026-12-12 — W2.2 slice 2, milestone 4: the review queue (`claude/w2-2-refund-review`)

- **Scope:** milestone 4 of `plans/w2-2-refunds.md`: refunds and
  repayments in the review queue, and "Pays back…". Built on milestone 3
  (#58).
- **Changes:**
  - loot-core: `reviewRefunds` and `refundCandidates` in
    `financial-sync/refunds.ts`; the app handlers `financial-refunds-review`,
    `financial-refund-decide`, `financial-refund-candidates` and
    `financial-refund-pick`. Decide and pick sync the plan with no bank
    refresh and return why the budget held the match, if it did.
  - desktop-client: `RefundReviewSection`, `RefundReviewRow`,
    `PaysBackPicker`, `useRefundReview`, `refundReviewModel`,
    `refundMessages`; "Pays back…" on money in in `ReviewQueueRow` (beside
    Split on phone). The page shares one refund review between the section
    and the picker, so a pick's message and Undo sit in the section.
  - Undo restores a decision's previous status and decider; Undo of a pick
    follows the server's steps (see the review fixes below).
  - FINANCIAL_DATA.md (In the review queue), DESIGN.md (the Review Queue as
    built), L020 status, the plan's Progress and Surprises, a release note.
- **Checks:** results in the PR. The loot-core and UI tests failed first.
  Mutations that each fail a test: no queue reload after Undo, no 30-day
  window, Undo with the pre-decision revision, no focus move after a pick.
  Exercised on a throwaway local server with fixture rows (Match, Undo,
  a refused pick, a held pick, a pick that confirms a proposal and its
  Undo), with before and after screenshots at 1280 and 375 in Normal and
  Late.
- **Notes:** the sync server's dev proxy points at port 3001; with another
  worktree's web server there, the screenshots used a local proxy in front
  of this worktree's servers.
- **Review fixes (coordinator, 2026-12-12):**
  - `/refunds/pick` returns `undo`, the steps that take it back
    (`undoOfPick`): the picked match, then each match it took the inflow
    from, restored as it was. A pick that changed nothing has none.
    `financial-refund-undo` applies them in order and syncs once; this
    replaces the budget's guess from the listed proposal.
  - An Undo the server refuses as changed, gone, in conflict or not allowed
    is dropped, in the refunds and the transfers hooks.
  - Held reasons in messages are sentences; an Undo back to an automatic
    match over the inflow's category says the match waits again.
  - Candidates are posted and in on-budget accounts, tie-broken by the
    server's ID; "Pays back…" only on bank rows. `PICK_WINDOW_DAYS` moved
    to `shared/refunds.ts` for the empty-list message. Picker buttons name
    payee, date and amount; focus goes to the message after the last Undo.
  - Each fix's test failed first; dropping the replaced matches from the
    server's steps fails the server test.
- **Remaining:** milestone 5 (Sandbox and Venmo fixture acceptance).

## 2026-12-12 — W2.2 slice 2, milestone 5: acceptance (`claude/w2-2-refund-acceptance`)

- **Scope:** milestone 5 of `plans/w2-2-refunds.md`: a Plaid Sandbox run of
  refunds and repayments, with invented Venmo mail, recorded in ROADMAP.md.
  Docs and screenshots only: the run found no bug.
- **How:**
  - A throwaway local server with the Sandbox keys from the server's env
    file, loaded without printing them, started from the shell (the
    browser pane's server process may not read that file). The data
    directory and test account were in the session scratchpad, deleted
    afterwards.
  - One Item seeded by token exchange with Plaid's custom Sandbox user, as
    in #51, and two invented Venmo emails (a request and its payment) run
    through `venmoEmailSource`, by a temporary uncommitted test file.
  - The app was driven in Playwright's Chromium through a local proxy in
    front of this worktree's servers, since another worktree's web server
    held port 3001.
- **Results:**
  - The Venmo payment was proposed as half of the dinner; **Match** took
    Food spent from 187.70 to 127.70.
  - Sandbox left the refund and its purchase without a merchant, so the
    refund was not proposed; **Pays back…** listed the purchase first, and
    the pick took General from 84.50 to 0.00.
  - Another sync changed nothing; Disconnect removed the Item.
  - Screenshots: `docs/pr-evidence/w2-2-refund-sandbox/`.
- **Remaining:** an automatic refund link on real merchant data, and Venmo
  request evidence, wait on the user's institutions and W1.3's Gmail fetch.

## 2026-12-12 — W2.2 slice 2: refunds with no counterparty (`claude/w2-2-refund-no-party`)

- **Scope:** the coordinator's call after the M5 Sandbox run, where a refund
  without a merchant was not proposed. Server detection only.
- **Changes:** `refunds/detect.ts` proposes, never links, an inflow with
  `refundHint` and no counterparty when exactly one same-account purchase
  of its exact amount is in the 90-day window. The `same-counterparty`
  signal is set only when there is a counterparty, and a link now requires
  it. FINANCIAL_DATA, the plan, ROADMAP and L020 say so.
- **Checks:** new detection tests failed before the change and pass after;
  each deny case was turned red by removing its guard (account, uniqueness,
  link) and restored.
- **Remaining:** not rerun on Sandbox; a "Pays back…" pick of such a refund
  is still recorded as a reimbursement, since the pick decides the kind by
  counterparty.

## 2026-12-12 — W2.2 slice 3 plan: wallet funding and withdrawals (`claude/w2-2-wallets-plan`)

- **Scope:** `plans/w2-2-wallets.md`, design first, for the user's decisions.
  Docs only.
- **Found in the code (not run):** the Venmo source already splits funding
  legs and fees, and slice 1's transfer matching probably links bank-funded
  payments and cash-outs. Gaps: Plaid's `transferHint: false` blocks
  linking; card-funded payments count twice (their funding leg is
  unverified, so it never reaches the budget); payments with no stated
  funding are left out; bank posting can exceed the 5-day window.
- **Decisions proposed:** six, each with a recommendation, from the
  Plaid veto to top-ups.
- **Remaining:** the user's decisions, then milestones 1–5.

## 2026-12-12 — W2.2 slice 3, milestone 1: wallets in fixtures (`claude/w2-2-wallets-m1`)

- **Scope:** `plans/w2-2-wallets.md` milestone 1, decisions 1 and 2.
- **Changes:**
  - `financial/wallets.test.ts`: a Plaid-shaped bank and card
    (`plaidSourceTransaction`) and invented Venmo receipts through
    `runSourceIngestion`. Each test checks the linked accounts and, apart,
    the outflows a category sees and the inflows To Budget would count.
  - `transfers/detect.ts`: a wallet's own transfer leg plus a description
    naming the wallet outranks Plaid's `transferHint: false`; wallet pairs
    6–7 days apart count only when neither row has a candidate within 5
    days and the wide pair is unique.
  - `package.json`: a `#venmo/*` import mapping.
- **Reverted in review:** making a card-funded payment's funding leg
  verified. It left an unlinked +X in the wallet (income), so only the net
  looked right. The leg stays unverified; the card case still counts twice
  in categories until milestone 2, held by a strict expected-failure test.
  A flat 7-day window was replaced by the tiered one after review showed
  it broke weekly series.
- **Checks:** fail-first: the Plaid-veto and 6-day cases (no link), and
  the weekly series and near-versus-far cases under the flat window (no
  link). Guards, passing before and after: a debit 8 days away; a debit
  not naming Venmo with Plaid's non-transfer category; a card-funded
  payment never linked to a Venmo-named debit of its amount; its funding
  leg kept out of the budget. Removing the wide-uniqueness check turns the
  two-wide-candidates test red.
- **Second review (2026-12-12):** the wide tier counted only the pairs that
  passed the "no nearer candidate" filter, so a 7-day pair could look
  unique and link while one side also had a 6-day pair; it now counts
  every wide pair. A 6–7 day automatic link was dissolved, and a nearer row
  linked in its place unseen, when that row arrived; a matched wide pair
  now stays a candidate, so the link becomes a proposal. Each has a pure
  fail-first test in `transfers/detect.test.ts` (the second across three
  runs), and reverting either half turns its test red.

## 2026-12-12 — W2.2 slice 3, milestone 2: funding matches on the server (`claude/w2-2-wallets-m2`)

- **Scope:** `plans/w2-2-wallets.md` milestone 2, with the coordinator's
  mechanism (derived wallet rows) and conditions. Server only; the budget
  writes nothing new until milestone 3.
- **Changes:**
  - `transfers/detect.ts`: funding matches after ordinary transfers, card
    (0 < fee ≤ 3% + 1¢) and unstated (exact), naming the wallet, within 7
    days; always proposed; a user's link stays while its pair qualifies.
  - `transfers/models.ts`: `TransferFunding` in the sealed evidence; no
    migration.
  - `transfers/projection.ts`: `walletRows` (funding leg, fee, unstated
    payment) while linked; the transfer's and unlink's in-side is the
    derived leg; funding matches stay out of the review list for now.
  - `loot-core` types: `LedgerPlanWalletRow`, `LedgerPlanFunding`,
    `walletRows`, and `funding` on transfers and unlinks.
  - L022 in ARCHITECTURE_LEDGER; FINANCIAL_DATA, Funding matches.
- **Checks:** nine funding tests failed first, then passed, including the
  card case once linked (it was the strict expected failure in milestone
  1). Replacing the funding-aware "still pairs" check with the plain one
  turns the re-ingestion test red.
- **Review (2026-12-12):** a card match needed a verified payment: a
  receipt with no transaction ID left the payment unverified, so linking
  would have written the charge and the fee but no payment. And a linked
  match kept the fee on record when a row was amended. Now a card match
  needs the leg's payment verified; a kept match refreshes its fee (or
  dissolves past the bound), and the projection derives the fee from the
  rows. Fail-first tests in `wallets.test.ts` (the amendment across
  syncs) and a pure `transfers/projection.test.ts`; disabling each guard
  turns its test red.
- **Remaining:** milestone 3 writes and deletes the rows in the budget;
  milestone 4 lists the proposals for review.

## 2026-12-12 — W2.2 slice 3, milestone 3: wallet rows in the budget (`claude/w2-2-wallets-m3`)

- **Scope:** `plans/w2-2-wallets.md` milestone 3: the budget writes,
  updates and deletes the rows a linked funding match owns, and links the
  charge to the derived leg. Branched from main after #66.
- **Changes:**
  - `financial-sync/wallet-rows.ts`: `removeWalletRows` (before any bank
    write, after the transfer and refund undo) and `writeWalletRows`
    (after the bank rows, before linking). Rows are written directly, not
    through the import path. Updates skip the transfer hooks. A row the
    user deleted stays deleted.
  - `coordinator.ts`: both steps in the one mutation; `walletRows` in
    `LedgerSyncResult` (and the client fixture).
  - FINANCIAL_DATA (Funding matches, in the budget); L022 status.
- **Checks:** six of the seven tests in `wallet-rows.test.ts` failed
  first (the seventh passed with nothing written, so it now first checks
  the rows exist). Disabling the deleted-row guard, the bank-row restore
  or the amount update each turns its test red. Moving the removal after
  the bank writes stays green: bank writes skip the hooks for linked rows,
  so the order is kept in code but no test can observe it.
- **Review (2026-12-12):** two must-fixes and three should-fixes, each
  with a fail-first test (11 failed first):
  - The sync's own deletions looked like the user's, so a match linked
    again after Undo, or back after leaving the plan, never got its rows
    (and the second was reported as undone by the user). Sync deletions
    are now recorded in `wallet-rows-<match>`, and the vanish path clears
    the link record.
  - Two devices could write duplicate rows. Now nothing is written while
    another device's link is on its way, and two live rows of one import
    ID hold the match (`duplicate-rows`).
  - Should-fixes: a closed wallet account holds the match; reconciled or
    split derived rows are never changed or deleted, and are reported;
    nothing is written while the link would be held.
  - Disabling each of the nine guards turns its test red.
- **Second review (2026-12-12):** derived rows now have row IDs taken
  from the match (`wallet-<match>-<kind>`), as #58's refund lines do.
  - Two devices that write them write the same row. `duplicate-rows` is
    kept only for a live row under another row ID.
  - A user's deletion holds only under the link it was made under: the
    marker records the revision the sync last wrote the rows at. A new
    link writes the row again.
  - A standing link is never held.
  - Seven tests failed first, and disabling each new guard turns its test
    red.
- **Remaining:** milestone 4 (the review queue, so a user can link a
  funding match; its release note); milestone 5 (Sandbox acceptance).

## 2026-12-12 — W2.2 slice 3, milestone 4: funding matches in the review queue (`claude/w2-2-wallets-m4`)

- **Scope:** `plans/w2-2-wallets.md` milestone 4, opening with the two
  fixes from the milestone 3 review.
- **Fixes (wallet-rows.ts):**
  - A row brought back from deletion clears `is_parent`: a fee the user
    split and then deleted came back as a parent with no live lines, and
    the match was held `split` forever. Its lines stay deleted.
  - A match that left the plan for a sync no longer clears `writtenAt`.
    The marker lists the rows the sync deleted (`syncDeleted`), so a
    return under the same link writes those again and honours the user's
    own deletions.
  - The two accepted trade-offs (whole-value marker, lost-device
    reconcile) are in FINANCIAL_DATA.
- **Review queue:**
  - Server: `transferReview` lists a proposed funding match with
    `funding.wallet` (the payment as the source has it; for a card, the
    payment the leg funds). Its in-side is the leg the link would write.
  - loot-core: `reviewTransfers` shows it once the charge is in the
    budget, with the fee in hundredths (`TransferReviewItem.funding`).
  - UI: the Transfers section shows "? funds a <wallet> payment", the fee
    first in the description line, the charge as the amount, Link and
    Not a match (notices "Matched." and "Kept apart."); Undo as for any
    transfer. No new colors.
- **Checks:** results in the PR. The two fix tests, the server card test,
  the loot-core card test and the three UI tests failed first. Exercised
  on a throwaway local server with fixture rows: Link wrote the card fee
  row in the wallet, Undo put the proposal back. Before and after
  screenshots at 1280 and 375 (`docs/pr-evidence/w2-2-wallet-review/`).
- **Notes:** the fixture's unstated match lost its bank debit to an older
  fixture refund row of the same amount, so the screenshots show the card
  case only; the unstated case is covered by tests.
- **Remaining:** milestone 5 (Sandbox and invented-mail acceptance,
  ROADMAP evidence).
- **Review fix (coordinator, 2026-12-12):** the review row's card fee is
  now the budget's charge less the payment, re-checked against the card
  bound (the row is left out past it), as the link writes it; it was the
  server's recorded fee, stale after an amendment. Fail-first: both cases
  of the new test failed on the old code. The undo/redo `syncDeleted`
  corner is noted with the accepted trade-offs. Not done: the fee in the
  mono face (it sits inside the one-line description text).

## 2026-12-12 — W2.2 slice 3, milestone 5: acceptance (`claude/w2-2-wallets-m5`)

- **Scope:** milestone 5 of `plans/w2-2-wallets.md`: a Plaid Sandbox run of
  wallet funding and cash-outs with invented Venmo mail, recorded in
  ROADMAP.md. Docs and screenshots only: the run found no bug.
- **How:** as #62. A throwaway local server with the Sandbox keys from the
  server's env file, loaded without printing them; a throwaway account and
  data directory in the session scratchpad, deleted afterwards; one Item
  seeded by token exchange with Plaid's custom Sandbox user; seven
  invented Venmo emails through `venmoEmailSource`, by a temporary
  uncommitted test file; the app driven in Playwright's Chromium.
- **Results:** bank-funded, standard and instant cash-outs linked
  automatically; card-funded (with a 1.20 fee) and unstated proposed and
  linked with **Link** in the review queue. Categories: General −67.30,
  Food −81.95, Bills −2.08, nothing uncategorized; the Venmo account
  0.00. Another sync changed nothing; Disconnect removed the Item.
  Numbers and the before state are in ROADMAP.
- **Notes:** the first seed gave the cash-out emails the body's first
  line as their subject, and the parser rejected them as unknown
  templates. They were sent again with the templates' subjects. The
  unstated case used an amount of its own (18.75), so it could not
  collide with another row, as it did with an old refund fixture in #68's
  screenshots.
- **Remaining:** the user's own institutions and Gmail fetch (W1.3);
  PayPal, top-ups and Venmo statements are out of this slice.

## 2026-12-12 — W2.3 slice 1 plan: a preview before history is written (`claude/w2-3-plan`)

- **Scope:** `plans/w2-3-history.md`, after the coordinator approved the
  W2.3 proposal. Docs only.
- **Found in the code (not run):**
  - mapping writes every row from the start date at the next sync;
  - Actual's strict-ID import merges only rows with no import ID, so rows
    from Actual's own bank sync or a file import are duplicated;
  - `reconcileTransactions` already has `isPreview`;
  - Load history is investment activity only, so it is out of this slice.
- **Decisions:** four, approved by the coordinator as recommended (adopt
  overlaps; a preview required on a first mapping; the held list in Review;
  a proposed, editable cutoff). The user may revisit.
- **Remaining:** milestones 1–4.

## 2026-12-12 — W2.3 slice 3: the W2 gate replay test (`claude/w2-3-gate`)

- **Scope:** the W2 gate on fixtures, from the approved W2.3 proposal. A
  test only: no product code changed.
- **Changes:** `sync-server/src/financial/gate.test.ts`. One invented
  month goes through the real Plaid store and `createPlaidIngestion`, the
  Venmo mail source, and PayPal-shaped observations through
  `store.ingest`, since there is no PayPal source (W1.4). The user's Link
  on the card-funded match is applied through `decideTransfer`.
- **Result:** no double count found. All four tests passed on the first
  run, so there was nothing to report before fixing.
- **Mutation checks**, each turning the test red, then reverted:
  - wallet-named debits no longer override Plaid's category: 3 red;
  - same-merchant refunds never linked: 3 red;
  - posting forgets its pending predecessor: 1 red.
  - A first refund mutation in the no-counterparty path stayed green,
    since this refund names a merchant; it was not a gap in the test.
- **Not covered:** the budget's own application of the plan, which
  loot-core's tests cover; the user's real sources.

## 2026-12-12 — W2.3 slice 1, milestone 1: server preview (`claude/w2-3-preview-m1`)

- **Scope:** `plans/w2-3-history.md` milestone 1.
- **Changes:**
  - `POST /financial/accounts/:id/preview` and `previewMapping` in the
    financial service. The service maps, projects and rolls back in one
    transaction.
  - A revision that hashes the account's rows and opening without the
    Actual account's ID.
  - `/map` takes an optional `previewRevision` with `budgetCurrency`, and
    refuses a changed one with 409 `financial-preview-changed`.
  - `mapAccount`/`unmapAccount` bodies moved into local functions so the
    preview reuses them.
  - loot-core: `MappingPreview` in `ledger-plan.ts`, and a thin
    `financial-account-preview` handler. The route needs its caller in the
    same change, per the sync-server guide.
- **Checks:** fail-first. The router tests had 5 red and loot-core's 4 red
  before the code. Mutation checks, each turning the test red, then reverted:
  - no revision check: 1 red;
  - no rollback: 3 red;
  - Actual account ID in the hash: 1 red.
- **Remaining:** milestones 2 to 4 (overlap classification and adoption,
  the screen, Sandbox acceptance). No release note yet: nothing a user sees
  changes until milestone 3.

## 2026-12-12 — W2.3 slice 1, milestone 2: budget preview and adoption (`claude/w2-3-preview-m2`, stacked on M1)

- **Scope:** `plans/w2-3-history.md` milestone 2, with the coordinator's
  two conditions added to the plan.
- **Changes:**
  - `loot-core/src/server/financial-sync/history-preview.ts`:
    - `summarize` (by month, pending, opening);
    - `findOverlaps`, which uses Actual's own `matchTransactions` for
      `merges` and a ±7-day, same-amount search of other sources' rows for
      `adopt` and `choose`; reconciled or split rows are `held`;
    - `isOnActualBankSync`;
    - `adoptRows`, which checks each row again before setting its import
      ID.
  - `financial-account-preview` returns the summary, overlaps and the
    bank-sync flag. `financial-account-map` takes `previewRevision` and
    `adopt`, adopts in one mutation after the server map, and puts the
    mapping back if that fails. `map-new` forwards `previewRevision`.
- **Decisions:**
  - A fourth kind, `held`, for reconciled or split rows.
  - A split entered by hand stays `merges`, since Actual's import merges
    into it today. This is reported to the coordinator as an open question.
- **Checks:**
  - The handler tests were written first: 5 red before the wiring.
  - `history-preview.ts` was written before its tests, so each rule was
    proven by mutation: 7 mutations, each red.
  - The handler mutations (no undo, revision not sent, no overlaps) each
    turned a test red.
- **Remaining:** milestone 3 (the screen), milestone 4 (Sandbox
  acceptance).

## 2026-12-12 — W2.3 slice 1, M1 review fixes (`claude/w2-3-preview-m1`)

- **Scope:** the coordinator's two should-fixes and four nits on #72.
- **Changes:**
  - The preview returns and hashes `deletions`, `transfers` and
    `walletRows` beside the rows and opening, and drops `balance`, which
    the opening carries. The hash leaves out what only the budget's own
    syncing changes.
  - `/map` takes `moveFrom`: unmap and map in one transaction, or 409
    `financial-mapping-changed`.
  - loot-core's map and map-new handlers forward it. When the budget
    account cannot be created, map-new moves back to the old account.
  - `useFinancialAccounts` moves in one request and no longer restores by
    hand. There is a new message for `financial-mapping-changed`.
  - `/map` with `budgetCurrency` but no `previewRevision` gives 400.
  - The revision is checked to be exactly 64 hex characters.
- **Deleted budget:** the shared middleware refuses it with 403
  `file-access-denied` before the store opens. The test now pins that
  (with no store opened), not `financial-budget-not-active`, which only the
  service raises.
- **Checks:**
  - Fail-first: router 8 red, loot-core 2 red, UI 4 red.
  - Mutations, each red, then reverted: no deletions (1), links and wallet
    rows unhashed (1), the move ignoring the current mapping (2).

## 2026-12-12 — W2.3 slice 1, M2 restacked on the fixed M1 (`claude/w2-3-preview-m2`)

- **Changes:**
  - Merged `claude/w2-3-preview-m1` with its review fixes.
  - The map handlers now carry both `previewRevision` and `moveFrom`
    (`mapBody`). A failed adoption after a move moves back to `moveFrom`
    with its old start date.
  - `MappingPreview` fixtures carry `deletions`, `transfers` and
    `walletRows` instead of `balance`.
  - The coordinator decided a hand-entered split stays `merges`. M3 shows
    it as "Will merge into your split".
- **Checks:** a new test for the move-back after a failed adoption; the
  mutation that drops it turns it red.

## 2026-12-12 — W2.3 slice 1, M2 review fixes (`claude/w2-3-preview-m2`)

- **Scope:** the coordinator's must-fix, three should-fixes and three nits
  on #73.
- **Changes:**
  - Overlaps in an account on Actual's own bank sync are all `held`
    (`actual-bank-sync`), and `adoptRows` refuses such an account.
  - The adoption holds the sync lock from the map to the last write, and is
    all or none: any pair that no longer fits undoes the map
    (`financial-adoption-changed`).
  - A failed undo returns `financial-adoption-not-undone`.
  - Transfer rows are `held` (`transfer`) and never adopted.
  - `adoptRows` checks each ID against this account's plan, read after the
    map, and the ±7-day window; `Adoption` no longer carries an amount.
  - Overlaps use only `plannedAdds`, the rows the sync would add.
  - FINANCIAL_DATA says re-importing an adopted file row adds a copy; the
    plan lists what M3 must explain.
- **Checks:**
  - Fail-first: history-preview 5 red, handler 7 red.
  - Twelve mutations, each red, then reverted: bank sync not held, adoption
    ignoring bank sync, transfer rows eligible, transfers adopted, no window,
    no plan check, not all or none, written rows kept in the adds, no lock
    check, no lock held, skipped not a failure, undo failure ignored. Plus
    overlaps from all upserts (1 red).

## 2026-12-12 — W2.3 slice 1, milestone 3: the preview on screen (`claude/w2-3-preview-m3`)

- **Scope:** `plans/w2-3-history.md` milestone 3, and the coordinator's
  follow-ups from the second review of M2.
- **Changes:**
  - Bank Sync: choosing a budget account (first mapping or move), a new
    account, or an earlier start date opens a preview under the row
    (`MappingPreviewPanel`, `MappingPreviewOverlap`, `mappingPreviewModel`).
    Import sends the revision and the rows kept; "Start after them" moves
    the date and previews again; Cancel saves nothing. A later start date
    saves at once. Messages for every adoption error and the stale preview.
  - loot-core: the map handler reads the mapping before an adoption and
    refuses without it; a lost map answer is checked against the server's
    mapping; map-new reads the mapping before a move. Overlaps carry every
    held reason, most restrictive first, and rows carry `split`.
  - FINANCIAL_DATA: the screen, held reasons, another device syncing during
    an adoption, and `post` having no timeout.
- **Checks:**
  - Fail-first: handler 4 red (+1 for map-new), history-preview 6 red. The
    16 changed and new UI tests fail on main's screen.
  - Mutations, each red, then reverted: 7 on the screen's logic and 8 on
    the handlers and overlaps (including the lock never released).
  - Exercised on a throwaway local server with one Plaid Sandbox Item and
    invented budget rows. All five overlap kinds showed; Import with one
    choice kept the user's payees, merged the split, added the reconciled
    row's bank copy beside it as told, and a second sync changed nothing.
    The Item, account and data were removed afterwards. Screenshots in
    `docs/pr-evidence/w2-3-preview/`.
- **Remaining:** milestone 4 (Sandbox acceptance and ROADMAP evidence),
  then slice 2 (the held list).
- **Review fixes (coordinator, 2026-12-12):**
  - A lost map answer counts as applied only when the server holds the
    account and the start date asked for. Before, the same account with
    its old date read as applied, and the adoption went ahead against the
    old date.
  - Accessibility:
    - "Checking…" is a status;
    - focus moves to the preview and back to the account's choice;
    - a disabled Import is described by its hint, which no longer relies on "?";
    - overlap rows have no label overriding their text;
    - the start date is locked while a preview is open.
  - Each fix has a test that fails without it. Six breaks, one per fix,
    each turned it red.

## 2026-12-12 — W2.3 slice 1, milestone 4: Sandbox acceptance and two preview fixes (`claude/w2-3-acceptance-m4`)

- **Scope:** `plans/w2-3-history.md` milestone 4, and the fixes the run
  called for (coordinator, 2026-12-12).
- **Findings:** the preview promised a Starting Balance that the sync does
  not write while rows of the user's own stay (`own-history`), and a move
  counted rows that stay in the old account.
- **Changes:**
  - `describeHistory` in history-preview.ts:
    - the summary covers only the rows to add;
    - `already` says where the other rows sit, and `alsoHere` lists the user's rows whose bank copy is elsewhere;
    - `ownRowsOutside` counts the user's rows that meet no bank transaction;
    - `balances` gives the bank's balance (opening plus posted rows), the account's balance, and the adds;
    - the opening is null when its row is in another account or deleted.
  - Panel: `afterImport` follows the person's ticks. The Starting Balance shows only when nothing of their own stays; otherwise the panel shows the bank's balance, the balance after import and the difference. A move says where rows stay and lists the user's rows that meet them.
- **Checks:**
  - Fail-first: core 4 (+1 for pending), UI 3.
  - Twelve breaks, each red. Three survived at first and got tests: a deleted row counted as staying, own rows outside ignored, a left-out row counted as added.
  - Sandbox, run on main's build and again on the fixed one.
    - Setup: one Item; invented budget rows; a stub SimpleFIN link through `simplefin-accounts-link` for the bank-sync case.
    - Every "after import" figure equalled the account after the sync, and every re-sync changed nothing.
    - The Items, the accounts and the data were removed afterwards.
- **Remaining:** slice 2 (the held list in Review). A real budget and link
  are still unverified. Follow-up: carry the account mask on the server's
  financial account entities, so two bank accounts of the same name at the
  same bank read apart on Bank Sync (today "Name (Institution)").
- **Review fixes (coordinator, 2026-12-12):**
  - The sync reads own history after pass 1, so an opening lands in the run that merges a hand-entered row. Before, it waited a sync, and the balance check offered an adjustment of its amount in between. A test runs `applyLedgerPlan` once; it fails on the old order. The two-sync test it replaces passed either way.
  - Posted rows only on every side, with pending apart.
  - `openingWaits` covers the opening the sync holds as `missing-row`.
  - Rows from another device are no longer called "already in this account" for a new account.
  - No zero opening.
  - Rows already linked here, and their opening, fold their move to the bank's amounts into "after import" (`follows`).
  - Closed targets: the preview refuses them (`account-closed`), so none is promised.
  - Ten breaks, each red.
- **Second review round (coordinator, 2026-12-12):**
  - The sync rule above.
  - Kept, merged and linked rows move to the side the bank's status leaves them on, in the model and in `follows`.
  - `openingWaits` uses the sync's own unsynced test (by id, not by an import-ID copy).
  - Bank accounts already filling the target are named, with the opening said to maybe wait.
  - The bank-amount change shows whether or not a Starting Balance does.
  - Six breaks, each red.
- **Third review round (coordinator, 2026-12-12):**
  - Split parents whose amount changes stay out of `follows`, as the sync holds them.
  - `amountsChanged` (linked rows only, no status moves, no opening) drives the "take the bank's amounts" line.
  - An opening whose acknowledged row is missing while a copy holds its import ID waits (`duplicate-rows`).
  - `openingHere` changes the "stays yours" sentence.
  - Sibling bank accounts: named with their bank (no mask reaches the client), a note when own rows stay, and no Difference.
  - A mixed coordinator test: one hand row merged, another kept, opening held `own-history`.
  - Nine breaks, each red.
- **Fourth review round (coordinator, 2026-12-12):**
  - `openingHere` is set only when the sync updates the opening (not reconciled, not a split it holds).
  - An opening whose acknowledged row is missing waits even when only a deleted copy is here.
  - A row in `mapping-conflict` is not followed.
  - `amountsChanged` is now a count, so changes up and down do not cancel out.
  - The "may wait" note is hidden when the opening is already here.
  - The mapping row's own sibling note names banks too.
  - Six breaks, each red.
- **Fifth review round (coordinator, 2026-12-12):**
  - `openingHere` means a live opening row in this account again. The new `openingHeld` covers a changed opening the sync holds (reconciled, or a split whose amount changes).
  - A reconciled opening the bank has not changed is here, not held, as `decideBankChange` returns before it checks `reconciled`.
  - A held opening shows its own amount, and says it stays.
  - "1 transaction … changes" uses `defaultValue_one`.
  - Six breaks, each red.
- **Sixth review round (coordinator, 2026-12-12):**
  - A held opening also shows the Balances group, so the difference from the bank is visible before the sync's balance check flags it.
  - A test for a reconciled opening whose only change is its date; it fails without the date check.

## 2026-12-12 — W2.3 slice 2, M1: the held list on the server side

- **Scope/branch:** `claude/w2-3-held-list`, from main c07986d5c.
- **Plan:** `plans/w2-3-held.md`, four decisions approved by the coordinator (the list is worked out when Review opens; the reasons listed; nothing written from it; links from the sync warning and the balance check).
- **Changes:**
  - `financial-sync/held.ts`: `describeHeld` runs `decideSync` and `decideOpenings` on the budget as it is, and `readHeld` reads the rows. Both write nothing.
  - `financial-held-review` handler, returning `{asOf, rows}`; an unreadable plan is an error, never an empty list.
  - `HeldRow`, `HeldReview` and `HeldListReason` model types.
  - `readOpenAccounts` exported from the coordinator.
  - A deleted row is shown as no row (see the plan's Surprises).
- **Checks:**
  - `held.test.ts`: every listed reason with both versions, nothing written, one account, and agreement with `applyLedgerPlan` on the same budget.
  - `app.test.ts`: the plan request, `asOf`, and the error and signed-out cases.
  - Breaks: listing deleted rows, showing a deleted row, ignoring the account, a removal as a change, the plan's account for a moved row, and an error as an empty list each turn a test red. Feeding own history in changes nothing (only `own-history`, which is not listed).
- **Remaining:** M2 (the section in Review), M3 (links, release note, Sandbox run).
- **Review fixes (coordinator, 2026-12-12):**
  - `undoRefunds` is split into `decideRefundUndos` (reads, decides) and the writes. The held list uses it, so a mirrored refund split the sync takes back first is not listed as `split`. A refund-mirror agreement case in `refunds.test.ts` fails without it.
  - Plan deletions carry `account` (server `projection.ts`), so a removal held as `missing-row` with no row here is listed under its account.
  - The release note says only what is true after M1; M2 and M3 amend it.
  - Three breaks, each red.
- **Second review (coordinator, 2026-12-12):**
  - `decideRefundUndos` restores an inflow once: a later record of lines on an inflow it restores no longer holds, as when restores ran in place. A two-record test passes on 337d3a7e2's `refunds.ts`, fails on the refactor without the rule, and fails when the rule is removed.
  - The list does not undo transfers before deciding which amounts land. This is recorded as a known difference (FINANCIAL_DATA, the plan): it writes only columns that decision does not read.

## 2026-12-12 — W2.3 slice 2, M2: the held list in Review

- **Scope/branch:** `claude/w2-3-held-review`, from main a4181652c (#79).
- **Changes:**
  - `HeldReviewSection`, `HeldReviewRow`, `useHeldReview` and `heldMessages.ts` in `components/review/`, mounted after Refunds and repayments.
  - The section says when the list was read and that it is what bank sync would leave alone as the bank last reported it. Each row gives the reason, what ends it, both versions, and "Show transaction": a filtered account on a wide screen, the transaction on a phone.
  - An unreadable list shows a problem with "Try again", never an empty list. Hidden when nothing is held and for a budget the server does not serve.
  - The page now uses the router, so the three Review page tests render inside a `MemoryRouter`.
  - Release note: now a feature, describing the section.
- **Checks:**
  - `HeldReviewSection.test.tsx` (7, real page and router): every reason's sentence for a change, a removal and an opening; both versions; no "Show transaction" without a row; where it lands on each width; the problem and "Try again"; hidden when empty, not served, or not synced.
  - Eight breaks each turn a test red.
  - Exercised on the demo budget with a temporary, uncommitted stand-in for the handler, which built invented held rows from demo transactions. "Show transaction" opened the filtered account at 1280 and the transaction at 375. Screenshots in `docs/pr-evidence/w2-3-held-review/`.
- **Remaining:** M3 (the sync warning's link and count, the balance check's line, Sandbox run, ROADMAP).
- **Review fixes (coordinator, 2026-12-12):**
  - Sentences:
    - A transaction held as `mapping-conflict` with no row: a different copy was deleted here, and the row bank sync wrote has not arrived.
    - An opening held as `missing-row` or `mapping-conflict`: it waits for rows for the account that another device wrote, which covers the `unsynced` path too.
    - An opening held as `duplicate-rows`: either two copies, or one copy while the recorded one has not arrived.
    - `account-unavailable` with no row: closed or deleted, with mapping elsewhere as the other way out.
    - Holds that wait on another device end "once this budget syncs", never "sync again".
  - A reconciled row says when its account hides reconciled transactions (wide screens only).
  - Errors: `local` (the budget's own failure), `network-failure`, and an error the server answered with each get their own sentence.
  - The "checked at" time carries the date when the list was not read today.
  - The three other Review suites answer the held list with an empty one.
  - Tests: every sentence branch (21 kinds and reasons, plus an unknown reason), both error kinds, the date, and the hidden-reconciled note. Ten breaks, each red.

### 2026-12-12 — Self-hosted PR 1a: the e2e suite runs against the server

- **Workstream/branch:** self-hosted migration, PR 1a of 4 (the coordinator
  split PR 1 so the e2e harness moves to the server while local mode still
  exists); `claude/self-hosted-1a-e2e-server`.
- **Changes:**
  - Playwright starts two throwaway sync servers per run
    (`e2e/server/start-server.mjs`: a temp data folder per server, removed
    on exit, stale ones swept by pid). The `app` project shares one; the
    `accounts` project gets an unclaimed one for `accounts-auth.test.ts`.
  - `e2e/global-setup.ts` signs up one owner with a password generated at
    runtime; tests sign in and open `/dev/demo`
    (`ConfigurationPage.createTestFile`). No credentials are committed.
  - `/dev/demo` (`DevDemo`, `devDemoRoute`): dev and e2e builds only. It
    makes the demo, uploads it, turns sync on and only then shows it.
  - Sync server: `BIG_MONEY_TEST_ONLY_DISABLE_RATE_LIMIT=1` turns off the
    request limit and the failed-sign-in limits, only on a server started
    with `NODE_ENV=test` (`util/rate-limit.ts`). Off by default.
  - Bug found by the move: closing a budget in a tab while another tab had
    it open left the first tab on "Connecting...": the SharedWorker
    coordinator dropped its requests while the new leader's backend
    started. The coordinator now holds them until a backend connects.
  - Removed: the onboarding e2e and its import fixtures (local mode only).
    Kept until PR 3: the Electron e2e's no-server page-model methods.
  - CI builds the sync server in the e2e and VRT jobs; `--browser=chromium`
    dropped (Playwright refuses it with projects).
  - `/dev/demo` makes the demo with the backend before the app shows it,
    so a visible budget is a finished, syncing demo (closing and reopening
    it raced with tests). Snapshot names keep `-chromium-` with projects.
- **Checks:**
  - e2e build, 4 workers, no retries: 166 passed (both projects).
  - `yarn typecheck`, `yarn lint:fix` clean; `yarn test --no-cache`:
    lage success 10, failed 0.
  - Fail-first: rate-limit suite (module missing), the e2e-switch login
    case (red with the `skip` removed), `devDemoRoute` (module missing),
    `dev-demo.test.ts` (red on the old bundle), and the coordinator case
    (red before the fix).
  - Production build served by a production server: `/dev/demo` lands on
    `/`, makes no budget. VRT in docker: 37 tests' screenshots changed by
    the server's title bar, regenerated scoped to their files; a full VRT
    rerun passed except one Reports sign-in timeout, which passed alone.
- **Remaining:** PR 1 (remove local mode, ConfigServer, `/dev/local`),
  PR 2 (upload offer), PR 3 (Electron), PR 4 (`yarn start` runs the server,
  hosting guide). The app checks GitHub for releases during e2e runs (403s
  in the logs); unchanged here.
- **Review fixes (coordinator, 2026-12-12):**
  - The rate-limit switch was guarded by a deny-list (`production` only), so
    a bare `node`, `yarn start:server` or the desktop app's server with the
    variable set lost every limit. It now needs `NODE_ENV` exactly `test`,
    which `start-server.mjs` sets. Tests cover unset, `development`,
    `production`, `Production`, `TEST` and the desktop environment; the
    unset case failed before.
  - Coordinator: held requests are released when a closing tab re-opens the
    lobby; when the group they wait on dies and none is left, the first
    waiting tab leads a lobby. A closed tab's held requests are dropped.
    Two tests, both red before.
  - The account page (desktop, mobile) and mobile Bank Sync had an empty
    padded wrapper around a section that renders nothing
    (`BankBalanceCheck` with no mapped bank account, `BankConnections`
    without Plaid). The components take the spacing as a `style` prop now.
    Main's baselines predate both sections, so the first regeneration had
    blessed the gaps; regenerated again for those files.
  - The stale sweep skips folders it cannot remove. CI runs 2 workers.
    `vrt-update-generate.yml` is left as on main (#76 deletes it).
  - Checks after merging c43852802: typecheck and lint clean;
    `yarn test --no-cache` lage success 10, failed 0; e2e 166 passed (4
    workers, no retries); full VRT in docker 165 passed, 1 skipped.
- **Second review (coordinator, 2026-12-12):** a test that a tab which
  closes while waiting is never made lobby leader (red without the purge in
  `removePort`).
- **Remaining (existing gap, not fixed here):** if the starting leader's
  backend reports `app-init-failure` (`coordinator.ts`, the
  `app-init-failure` branch), its group stays, and requests held for it
  wait until another backend connects.

## 2026-12-12 — CI on GitHub-hosted runners (`claude/ci-github-runners`)

- **Scope:** stop CI runs that could never succeed in this repo.
- **Cause:** the workflows came from upstream Actual and ran on Depot runners
  (`depot-ubuntu-latest` and others), which this repo does not have. Their
  jobs stayed queued until cancelled, and several `pull_request_target`
  workflows failed at startup, sending a failure notice each time.
- **Changes:**
  - Every kept workflow runs on GitHub-hosted runners (`ubuntu-latest`,
    `ubuntu-24.04`, `ubuntu-22.04`, `windows-2022`, `macos-latest`). The Depot
    test-report steps and their OIDC permission are removed.
  - Removed workflows that serve only upstream: publishing (npm, Docker,
    Flathub, Microsoft Store, nightly Electron, Netlify, CRDT), release-branch
    cuts, Discord, Weblate strings, the theme catalog scan, issue bots, the
    fork welcome, points counting, the news feed check (it rebuilds the feed
    from upstream's blog, which never matches the fork's own feed), the stale-PR closer (it would close agent
    PRs), autofix.ci (needs its app), size comparison, and the `/update-vrt`
    pair (needs a token this repo lacks). The running-vrts skill and the VRT
    comment no longer point at `/update-vrt`.
  - Removed what only those workflows used: the points and feature-request
    scripts, the bundle-stats comment scripts, the `@octokit/rest`,
    `minimatch` and `p-limit` devDependencies, the Depot E2E report job and
    JUnit uploads, and actionlint's `depot-*` runner allowance.
  - Removed dependency review: it needs the repository's dependency graph,
    which is off. Turn that on in the repo settings before bringing it back.
  - Kept: agent files, check (lint, typecheck, tests), build, CodeQL, e2e,
    API browser test, Electron PR build, CRDT version,
    do-not-merge, docs spelling, release notes, the `[AI]` label,
    and the VRT and migration comments.
- **Checks:** `python3 scripts/agent_files.py check` ok; oxfmt clean on the
  changed files. Whether each kept workflow passes on GitHub-hosted runners
  is awaiting this PR's own CI run.

## 2026-12-12 — Clear knip's unused-code findings (`claude/knip-clean`)

- **Scope:** make CI's `knip` job pass on `main`.
- **Findings and resolutions:**
  - `bin/generate-brand-assets.mjs` (BRAND.md says to run it by hand) and
    `bin/setup-plaid.mjs` (PLAID.md, README, and `setup-plaid-sandbox.sh` run
    it): kept and declared as root entries in `knip.json`. That makes knip
    see the root `sharp` devDependency the brand script imports. The script
    shells out to macOS `iconutil`, now listed in the root `ignoreBinaries`.
  - `packages/cli/scripts/verify-categorization.mjs` (the smoke test in
    CATEGORIZATION.md and the CLI guide): kept and declared as a CLI entry,
    alongside `src/index.ts` so the CLI's default entry still counts.
  - Sidebar `Item.tsx`: deleted. Its only importer, `PrimaryButtons.tsx`,
    went in the Night Shift restyle (#7).
  - `hooks/useSendPlatformRequest.ts`: deleted. Its last caller was removed
    in "Improve recurring discovery and schedule review".
  - `sync-server/src/financial/index.ts` and `profiles/index.ts`: deleted
    rather than wired in. Every caller imports the owning file through the
    `#financial/*` and `#profiles/*` subpaths (schema, repository,
    validation, test helpers), most of which the barrels never exported, and
    there is no bare `#financial` alias. Routing callers through them would
    be a broad rewrite, not a trivial wiring. FINANCIAL_DATA.md now
    describes the subpath imports.
  - `@fontsource-variable/inter` (desktop-client): removed; the Night Shift
    restyle replaced Inter with IBM Plex.
  - `packages/desktop-client/src/setupTests.ts` and
    `@testing-library/jest-dom` from the brief were already gone on `main`.
- **Checks:** `yarn knip` exit 0 (after `yarn build:plugins-service`, as CI);
  `yarn typecheck` 10/10; `yarn lint:fix` clean; `yarn test` 10/10.
- **Remaining:** knip's configuration hints (stale ignores, loot-core entry
  globs) are not failures and are left for a separate cleanup.

## 2026-12-12 — W2.3 slice 2, M3: links to the held list, and Sandbox acceptance

- **Scope/branch:** `claude/w2-3-held-links`, from main c43852802 (#80).
- **Changes:**
  - `shared/held.ts`: the reasons the list shows, used by the server list and the client.
  - The bank sync warning counts those reasons, openings included, in the singular when there is one. Its "Review" button opens Review (`openReview`, passed by the sync mutation).
  - Rows Actual's import left out (`not-imported`) get their own warning. The user's own choices get none.
  - `BankBalanceCheck`: once it has a check, it reads the account's list (`useHeldCount`). When anything is held it says how many, with "See why", which opens Review. It says nothing when the list cannot be read.
  - Docs: FINANCIAL_DATA (the held list), the plan (M3 done, Surprises), ROADMAP (the Sandbox run).
  - Release note `held-links.md`.
- **Checks:**
  - `syncNotifications.test.ts`: the count leaves out `deleted-by-user` and `own-history` and takes openings; the button calls `openReview`; singular; no warning for the user's own choices alone; the `not-imported` warning.
  - `BankBalanceCheck.test.tsx`: the count, the request for this account only, "See why" reaching `/review`, the singular, and nothing shown for an empty list, an error answer, or a thrown one.
  - All 9 new tests failed first. Eight breaks each turned one red.
  - Sandbox, on a throwaway server with a `user_transactions_dynamic` Item:
    - A reconciled pending row was posted by the bank and listed as `locked`.
    - Bank Sync warned with "Review", and Review listed the row.
    - The balance check named one held transaction.
    - Unreconciled and synced, the row posted and the list emptied; the next sync changed nothing.
    - The Item, the server's data and the seed script were removed afterwards.
  - Screenshots in `docs/pr-evidence/w2-3-held-links/`. "Before" was taken with main's three client files on the same budget: no Review button, "1 bank transactions", and no balance-check line.
- **Remaining:** slice 3 onward per the plan; not run on a real budget or bank link.
- **Review fixes (coordinator, 2026-12-12):**
  - The balance-check line reads the list again on every change to the budget's rows (`sync-event` for transactions, accounts or preferences). Unlocking, reconciling or splitting the held row cleared nothing before, since the balance stays put.
  - One account's list counts each row against the account its bank account maps to: the upsert's or opening's account, or the deletion's, falling back to the row's when an older server sent none. A row the user moved no longer counts against the account it was moved to. A removal from an older server with no row here is in the full list only, as documented in FINANCIAL_DATA.
  - The held line is its own `role="status"`.
  - The plan's decision 1 now says `not-imported` gets its own warning.
  - Tests:
    - The line clears after an unlock that leaves the balance unchanged.
    - The held line is announced.
    - A moved row counts in checking and not in savings.
    - The older-server removal is in no account's list. This pins existing behaviour, so it passes on the old code.
  - Five breaks, each red.

## 2026-12-12 — W2.3 acceptance record in ROADMAP

- **Scope/branch:** `claude/w2-3-acceptance-record`, from main c815c5645 (#82). Docs only.
- **Changes:**
  - ROADMAP W2.3: an acceptance record that checks each "Done when" criterion against its evidence (#71–#75, #79–#82). It lists slices 4 (source replacement) and 5 (reprocessing with balance history) as not started, and names the steps that need the owner's real budget and bank.
  - W2.3's plan line now says slices 1–3 are done.
  - W2.2 slice 1's note on W2's gate now says the gate runs on fixtures, and that running it on real sources waits on W1.3 and W1.4.
- **Checks:**
  - Every claim was checked against FINANCIAL_DATA (precision table, sub-cent and precision-loss rejection) and the merged PRs.
  - `yarn lint:fix` and `python3 scripts/agent_files.py check` are clean.
- **Remaining:** W2.3 slices 4 and 5; the owner's real-institution runs.

## 2026-12-12 — W2.3 slice 4 plan: replacing a source

- **Scope/branch:** `claude/w2-3-replace-plan`, from main d172e7da2 (#89). Plan only.
- **Changes:** `plans/w2-3-replace.md`, status proposed.
  - **The cases:** the owner's likely first real link (an account on Actual's own bank sync and/or file imports, with hand-entered and reconciled rows, moved onto Plaid) and a re-linked Plaid Item, in one replace flow that reuses slice 1's preview.
  - **Five decisions** for the coordinator: one flow; reconciled and split pairs adopted in a replacement; the cutoff; how the old source is retired; undo until the first sync.
- **Findings in code** (recorded in the plan):
  - A re-linked Item is a new financial account. Its rows are added again, with a second Starting Balance, because overlaps skip Big Money IDs.
  - Disconnecting an Item keeps its financial account and mapping.
  - Actual's `account-unlink` deletes a GoCardless requisition, which can't be undone.
- **Checks:** `yarn lint:fix` and `python3 scripts/agent_files.py check`.
- **Remaining:** approval, then M1–M4.

## 2026-12-12 — W10 plan and milestone 1: alerts model, store, inbox routes (`claude/alerts-framework-35cda9`)

- **Scope/branch:** `claude/alerts-framework-35cda9`, from main c43852802.
- **Plan:** `plans/alerts.md`, approved by the coordinator (2026-12-12). New workstream W10 in ROADMAP. Q3–Q6 adopted as defaults; Q1, Q2 and Q7 (phone channel, lock-screen detail, HTTPS) wait on the owner and block M3 only.
- **Changes:**
  - `sync-server/src/alerts/`: models, schema and migration `1797400000000-alerts` (`alerts`, `alert_user_state`), payload parsing, a profile-scoped repository sealing payloads with the vault, the service (raise as an upsert, resolve from complete reports, reopen, variant changes, per-person read and dismiss, 30-day inbox), the pure `connection.attention` source, `alerts.evaluate` and `alerts.sweep` jobs, and `/alerts` routes.
  - `connectors/refresh.ts`: `connectorRefreshJob` takes an `onAttemptEnd` callback; `background-jobs.ts` uses it to queue an evaluation 30 s after each attempt, registers the alert jobs when Plaid is configured, and schedules the hourly sweep.
  - `plaid/router.ts`: a new webhook and a connection's removal queue an evaluation.
  - loot-core: `alerts-get`, `alerts-mark-read`, `alerts-dismiss` (`server/financial/alerts.ts`), `ALERTS_SERVER`, `AlertEntity` and `AlertInbox` types.
  - Docs: ALERTS.md (new), ROADMAP W10, ARCHITECTURE_LEDGER L023 and the system map, the sync-server guide's module table. Release note `alerts-connection-attention.md`.
- **Decisions:** one alert per profile with read and dismissed per member (coordinator note 2); the alert carries the health's machine fields and never its message, so the inbox can word it with Bank Sync's own functions (note 1); `pending`, `refreshing` and `retrying` leave an open alert alone, so a retry never resolves it early; a changed `state:action` surfaces an open alert again.
- **Checks:**
  - `alerts/alerts.test.ts` (19) and `alerts/router.test.ts` (9) on real SQLite; loot-core `alerts.test.ts` (4).
  - Breaks, each red: keeping `unknown` keys out of the resolve set; ignoring a variant change; storing the payload unsealed; dropping the per-person join; marking by id without the profile; not calling `onAttemptEnd`; treating `healthy` as unknown.
  - Not shown red: the 30 s evaluation delay. The test runs with the delay, but setting it to 0 still passed, because the refresh's outcome is recorded within microseconds of `onAttemptEnd`. The delay stays as a margin, not as tested behavior.
  - `yarn typecheck`, `yarn lint:fix` clean. The first `yarn test --no-cache` caught 4 sync-server files failing to load `#alerts/jobs` (lint had rewritten a relative import); `package.json` now maps `#alerts/*`. Rerun: `success: 10 … failed: 0`; sync-server alone 1737 of 1737.
  - M3 plan amended for the owner's Tailscale-only server (coordinator, 2026-12-12): offline alert detail cached from the push, `channel.push_stopped` on 404/410, resubscribe on open, last delivery in Settings.
- **Not exercised:** a live server with Plaid Sandbox (the inbox has no screen until M2; the jobs were run end to end in tests with a fixture connector).
- **Remaining:** M2 (inbox screen), M3 (Web Push, after the owner answers), M4 (more sources, preferences), M5 (webhook), W10.4.
- **Review fixes (coordinator review of #83 at 000527d8d):**
  - Must-fix: the variant is the verdict (`severity:reason`), not the raw health state, so "sign in soon" no longer surfaces again each time a refresh starts and ends. `action_needed` with action `wait` is a `warning`.
  - Jobs gain `afterOutcome`, called once an attempt's result is recorded. The refresh job queues evaluation from it with no delay; `onAttemptEnd` and the 30 s delay are gone. That delay could be skipped anyway, because a rerun is requeued at once and joining keeps the earlier run time.
  - Sources report `subjects`; an alert whose subject is gone is deleted with its member state. The hourly sweep purges alerts resolved more than 30 days ago and also evaluates profiles that have open alerts.
  - `alert_evaluations` (in the same unreleased migration) keeps the last evaluation time per profile and type. Evaluation takes its time before reading, and an older report changes nothing.
  - `list` skips a row it cannot read back, logging only its id and type.
  - `plaid/router.ts` imports `#alerts/index`. ALERTS.md notes that a member added later sees open and recent alerts as unread.
  - Tests, each shown red first or by a break: the flapping variant and `wait` severity (red before the change); the hook moved ahead of `finish` (the jobs test and the alert race test both red); no purge, no removal, no skip of bad rows, no watermark, and watched profiles only (each red).
- **Re-review follow-ups (coordinator, #83 at 26b57da78):**
  - `afterOutcome` is skipped while the worker stops, including a run that ends in the grace period, and a rejected promise from an async hook is caught and logged. Each has a jobs test that was red first.
  - A stored evaluation time later than the current clock is ignored, so a clock that jumped back cannot freeze evaluation. `apply` takes the time it is applied as a third argument. The test was red first.
  - The purge test checks that another profile's recent alerts survive. Its evaluations report nothing, so the asserts cannot race them.
  - JOBS.md and ALERTS.md: the hook is at most once (an alert can be up to about an hour late until the sweep), and switching Plaid between Sandbox and Production deletes the other environment's alerts.

### 2026-12-12 — Self-hosted PR 1: no budgeting without a server

- **Workstream/branch:** self-hosted migration, PR 1 of 4;
  `claude/self-hosted-1-remove-local-mode`, from main 7c712fb2c.
- **Decisions (coordinator):** remove the screens and modes only; the
  internal `'no-server'` status and its branches go in PR 1b, with an unknown
  server read as offline. The desktop e2e drops its local-mode tests now and
  is rewritten against a server in PR 3. On the web the server is the page
  origin; `REACT_APP_BIG_MONEY_SERVER_URL` stays for the desktop app; the Node
  API and local budgets are untouched (PR 2 offers the upload).
- **Changes:**
  - Removed `ConfigServer`, `ServerURL`, `DevLocalMode` (`/dev/local`,
    `/dev/server`), `WelcomeScreen` ("Try the demo"), and local mode
    (`isLocalModeAllowed`, `shouldReturnToAccountServer`). Signed in, `/`
    is always the account home; the budget list loses its local-mode Import
    and Create test file buttons; the server menu loses Change server URL.
  - loot-core: nobody is signed in while the app has no server
    (`subscribe-get-user`); the old `did-bootstrap` flag no longer counts as
    signed in, so a device left in local mode gets Log in.
    `get-did-bootstrap` and the null server URL are gone.
  - The backend points at the app's server as it starts (`initApp`), before
    any handler runs: on the web the page origin comes in the worker's init
    message; the desktop backend is built with the same
    `REACT_APP_BIG_MONEY_SERVER_URL` as its window (`vite.desktop.config`)
    and `desktop-electron/server.ts` passes it in. Addresses are compared
    normalized (`shared/server-url.ts`: case, default port, trailing
    slash). Switching servers drops the session, keys and last budget of
    the old one (`forgetSession`, shared with sign-out), so its token is
    never sent anywhere. The log-in screens show the error screen when the server
    does not answer.
  - Desktop e2e: `onboarding.test` and `settings.test` deleted, with the
    page-model methods and `bootstrap-page.ts`; `navigation-security` waits
    for Log in or the error screen instead of `/config-server`, its security
    assertions unchanged.
  - Docs: desktop-client guide, USER_ACCOUNTS (decision 8, milestone 6),
    ARCHITECTURE_LEDGER, CATEGORIZATION, the review-actual-pr skill.
- **Checks:** fail-first `auth/app.test.ts` (a device with `did-bootstrap`
  and no server was signed in) and `accountServer.test.ts` (the build URL
  overrode the origin); typecheck and lint clean; `yarn test --no-cache`
  lage success 10, failed 0; e2e 166 passed; full VRT in docker 165 passed,
  1 skipped, no screenshot changed; by hand in Playwright's Chromium, the
  removed routes land on Sign up signed out and on the budget signed in.
  Desktop e2e not run: it needs native modules rebuilt for Electron.
  Review round: `e2e/account-server.test.ts` (a signed-in browser that
  stored another server sends nothing there and gets Log in; red on the
  previous build) and a `set-server-url` unit test (the old token survived
  a switch; red before `forgetSession`). Second round: `main-init.test.ts`
  (`initApp` with another stored server and a token sends nothing with the
  token, red when `initApp` ignores its server; the same server spelled
  with a slash or `:443` keeps the session, red with an exact comparison),
  `shared/server-url.test.ts`, and the e2e test checks it records the
  backend's own requests.
- **Remaining:** PR 1b (`'no-server'` status), PR 2 (upload offer), PR 3
  (desktop app onto the server, desktop e2e run for real, and bring back
  the Electron export-download test deleted with `settings.test.ts`), PR 4.
