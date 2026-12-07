# Know Thy Wealth Architecture Ledger

This ledger records how Know Thy Wealth is built, why its boundaries exist, and what
remains incomplete. Initial entries were recorded on 2026-11-12. This ledger was reconciled with
main on 2026-11-13 for W2 publication. Implementation evidence is branch-specific
until merged.

## Current system map

| Boundary                            | Responsibility                                                                                          | Detailed reference                                                     |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Actual engine and clients           | Local budget ledger, budgeting, UI, and synchronization inherited from Actual                           | [Agent package guide](../../AGENTS.md#architecture--package-structure) |
| Plaid module in the sync server     | Authenticated connection lifecycle, provider requests, encrypted provider records, webhook verification | [Plaid infrastructure](PLAID.md)                                       |
| Financial module in the sync server | Connector-neutral accounts, transaction observations, durable ingestion, and pure ledger projection     | [Financial data contract](FINANCIAL_DATA.md)                           |
| Future product work                 | Additional connectors, categorization, subscriptions, portfolios, profiles, and redesign                | [Workstreams and acceptance criteria](ROADMAP.md)                      |

The server's provider and canonical financial stores are separate from Actual's
budget ledger. The current financial module returns a projection; applying it to
the client ledger still needs an integration coordinator.

## Recorded architecture

### L001 — Preserve the local-first Actual foundation

**Status:** Implemented foundation; product extensions are in progress.

Know Thy Wealth forks stable Actual v26.11.0 to retain its budgeting engine, local
storage, and synchronization while developing its own interface and financial
features. The starting point is commit
`1766241e3f4b3c578e424c4fa15f1eb83c0da17d` (tag `big-money-base-v26.11.0`).
Keeping that foundation avoids rebuilding ledger and sync behavior, but new work
must respect the existing client/server boundaries and account for upstream
compatibility. Visual redesign remains a separate roadmap workstream.

### L002 — Run provider integrations through the local sync server

**Status:** Plaid infrastructure implemented; live connectivity unverified.

Plaid uses the existing server's authenticated sessions, budget access checks,
and SQLite storage. Hosted Link supplies initial consent without requiring new
client UI. Provider tokens and payloads use authenticated encryption with a
server-held key; the server can decrypt them, so this storage is not end-to-end
encrypted. Plaid requests leave the local machine for Plaid's external service.

This keeps credentials outside browser code and shares connection infrastructure
across supported products. Product access still depends on configuration,
consent, and provider availability. Initial operation assumes one server process;
automated refresh jobs and broader deployment coordination remain future work.
See [PLAID.md](PLAID.md) for supported flows and limitations. Implementation:
[e0a19afb2](https://github.com/zchhuang/big-money/commit/e0a19afb2ef69fd60b42a0efe3aee243355742d5).

### L003 — Separate source observations, canonical records, and ledger output

**Status:** W2.1 implemented internally; ledger application and reconciliation remain open.

Connectors normalize into a shared financial model rather than writing directly
to Actual transactions. Durable source identities and observations preserve
provenance and replay behavior; mappings associate canonical accounts and
transactions with Actual IDs. Money uses exact integer minor units with explicit
currency and scale. Conversion to Actual's amount representation must be exact.

This boundary lets bank, card, and wallet ingestion share financial rules while
retaining provider evidence. It adds a separate store and mapping lifecycle that
must be maintained. Projection excludes records that cannot safely enter the
ledger, including pending, unverified, unmapped, and incompatible amounts.
It preserves user-owned categorization fields. No automatic client-ledger writes
exist yet. Since 2026-12-06 an authenticated `/financial` API lists accounts and
maps them to Actual accounts with an import start date; loot-core is its caller.
It reuses the Plaid encryption key, so it exists only when Plaid is configured.

Sources enter through one `SourceAdapter` interface and one ingestion job
(2026-12-06). An adapter lives beside its connector and only normalizes;
`financial/` owns account registration, change detection, versions, removals,
and the atomic scope of each batch, and holds no provider knowledge. Plaid is
the first adapter. The Plaid service runs it for the affected Item after every
account refresh, transaction sync, and Link completion, so `plaid/` depends on
`financial/` and never the reverse. See
[FINANCIAL_DATA.md](FINANCIAL_DATA.md) for the contract and test evidence.
Implementation:
[dde7015ed](https://github.com/zchhuang/big-money/commit/dde7015edf18dc959cf8f0ebf97168780e634e53).

### L004 — Separate module responsibilities within each feature

**Status:** Adopted convention; financial module refactored to demonstrate it.

Models define contracts, repositories own scoped persistence, services own
business decisions and orchestration, and projections perform pure conversion.
Transport owns authentication/authorization and HTTP concerns. Composition keeps
the public interface small; a module adds only the layers its behavior needs.

This makes business rules usable and testable independently of HTTP and SQL while
keeping atomicity and authorization explicit. The financial module retains its
existing `createFinancialStore` interface through a small composition wrapper.
The authoritative rules are in
[AGENTS.md](../../AGENTS.md#module-responsibilities), with enforcement in
[review guidance](../../CODE_REVIEW_GUIDELINES.md#module-responsibilities) and the
[commit skill](../../.agents/skills/committing-actual-changes/SKILL.md).
Implementation:
[80aabb531](https://github.com/zchhuang/big-money/commit/80aabb5313ea16df01178c56dc582c557ae819f8).

### L005 — Keep the desktop data folder across the rebrand

**Status:** Implemented (2026-12-06, PR 7).

The desktop app's `productName` is now "Know Thy Wealth", and Electron names
the per-user data folder after it. That folder holds `global-store.json`
(settings, a custom budget folder, sync-server config) and the embedded sync
server's `server-files/` and `user-files/`. On the first launch after the
rename, if the old `Actual` folder exists and the new one holds neither
`global-store.json` nor the `.copied-from-actual` marker, the app copies the old
folder into the new one before Electron is ready. The test is on contents, not
on the folder existing, because Electron may create the folder early. Fresh
installs start empty.

Copying rather than sharing is deliberate. Upstream Actual still uses the
`Actual` folder, and this fork's sync-server migrations (Plaid, financial data)
recorded there would stop upstream's embedded server, or a downgrade, from
starting. The cost is that changes made in one app after the copy do not reach
the other. A symlinked `Actual` folder is copied from its target, so the link
is not carried over, and Chromium's caches are skipped. The copy goes to a
temporary folder first and the marker is written last, so a copy cut short by a
crash is redone on the next launch. A copy that fails with an error (no disk
space, a locked file) leaves a `.copy-from-actual-failed` marker, shows the user
an error once the app is ready, and is retried on the next launch, overwriting
any settings the app wrote in between; the old folder is never changed. Two
instances started at once on that first launch can race over the temporary
folder, since the app takes no single-instance lock. Windows Store installs changed
package identity and keep their data in a separate container the copy cannot
reach. Budgets in the default documents folder are unaffected: `loot-core` still
names it `Actual`. Source: `packages/desktop-electron/legacy-data-dir.ts`.

## Boundaries still to decide

These are planned work, not implemented architecture:

- Profile identity, household sharing, and isolation beyond current budget scopes.
- Gmail authorization and Venmo email ingestion, with any scraping job designed
  separately; PayPal and Fidelity connection paths still need validation.
- Integration of the CLI categorization review and optional local model with
  canonical financial ingestion; see [CATEGORIZATION.md](CATEGORIZATION.md) for
  the implemented CLI workflow.
- Portfolio ownership, valuation/history, and investment transaction semantics.
- Refresh scheduling, reconciliation previews, and application of canonical data
  to the Actual ledger.

Use [ROADMAP.md](ROADMAP.md) for priorities, dependencies, and completion gates.

## Maintaining this ledger

When a change alters storage ownership, a shared contract, an integration or trust
boundary, or module responsibilities, update this ledger in the same task.
Record the choice, reason, consequences, implementation status, and a source or
commit reference. Update detailed contracts in their existing documents and link
them here. Keep planned choices explicitly marked until acceptance evidence exists.

Retain historical rationale when replacing a decision: mark its entry superseded
and link to the replacement entry with the next `L` number. Routine implementation
changes belong in Git history. Review is complete when affected ledger entries
match the implemented code and remaining limitations are explicit.
