# Categorization and Local AI (W3)

Categorization review runs in two places on one engine: the app's **Review**
screen (W3.1, below) and the `actual categorize` CLI. Both use the existing
financial engine and category/rule system, and both work with no model. The
engine (queue, correction suggestions, guarded approval and undo, recovery)
lives in `packages/loot-core/src/shared/categorization/`; each front end has
its own ledger adapter and feedback store.

## Review Queue in the App

The queue is the **Needs you** lane beside each account page (DESIGN.md,
Accounts, Review lane): docked from 1800px wide, a drawer below that opened
from the header's "Needs you", and on a phone the **To review** tab of
Accounts (`/accounts/to-review`). `/review` opens it. On one account's page it
lists that account's transactions; on All accounts, a type or a budget view,
every account's. It lists each uncategorized transaction in open, on-budget
accounts, newest first: split parts included;
split parents, transfers, starting balances and zero amounts left out, as in
the CLI. It works with the keyboard alone:

| Key                  | Does                                                      |
| -------------------- | --------------------------------------------------------- |
| `↑` `↓` (or `j` `k`) | Move the cursor                                           |
| `x` or Space         | Select or clear the row under the cursor                  |
| Enter (or `c`)       | Choose a category for the row, or for the whole selection |
| `a`                  | Accept the suggestion (row or selection)                  |
| `d`                  | Dismiss the suggestion (row or selection)                 |
| `s`                  | Split the row into categorized parts                      |
| `z` or Cmd/Ctrl+Z    | The app's undo (Cmd/Ctrl+Shift+Z redoes)                  |
| Escape               | Clear the selection                                       |

The keys act while the list has focus; once Tab moves focus to a row's
button or into the split editor, keys belong to that control. The same
actions are buttons on each row and in the selection bar, which sits above
the tab bar on a phone. "Accept N suggestions" accepts what is on screen.

**Categorize** (on a row with no suggestion) and **Categorize all** (the
header's primary button) go one step further: they ask the AI about the rows
that have no suggestion, then apply every suggestion at once, without showing
it first (L040). What they change is one batch, so one undo takes it back.
Only rows on screen at the press are touched, the queue works meanwhile, and a
choice made by hand meanwhile stands. The message counts what is left
by reason (no category fits, the AI was not sure, not asked, and so on), and after Categorize the row itself says why it was left. With AI off, only suggestions from corrections are applied. Closing the lane
before the answer comes changes nothing.

- **Suggestions** are the CLI's correction suggestions: two consistent
  approved corrections for the same payee, account and direction of money
  suggest that category for the next one. With AI on, a model is asked about
  what is left (below).
- **Explicit choices win.** A category picked by hand applies to every
  selected row, even one with a different suggestion, and is never credited
  to a suggestion, even when it agrees; only Accept credits one. On this
  device the queue never replaces a category already set; a row categorized
  elsewhere in the meantime is left as it is and reported. Across devices
  that holds only after sync: the budget's sync is last-writer-wins per
  field, so a category chosen offline on one device can be overwritten by a
  queue change made later on another.
- **Bulk edits and splits are one change.** Each is one step on the app's
  undo stack and a batch in the journal. A split is made through Actual's own
  split code, and one undo joins it back into one transaction.
- **Undo is the app's own** (decided 2026-12-18, UNDO.md): `z`, Cmd/Ctrl+Z and
  the Undo message take back the last change, wherever it was made, and
  Cmd/Ctrl+Shift+Z redoes it. The journal follows each step: a choice undone
  no longer counts toward suggestions, and a suggestion dismissed comes back.
  `categorization-undo` (the journal's own, refusing when a transaction
  changed since) is still there for the CLI.
- **Interrupted changes** are finished or marked as conflicts (as `recover`
  does in the CLI) each time the queue loads.

### Categorize in Accounts

An account page does the same for its own list, without the lane (on a
computer; a phone has To review). **Accept**, after "Food ? check" in any
row with a suggestion, takes that suggestion as shown, as Accept in the lane
does, and is one step on the app's undo. **Categorize all**, beside Add New, takes
everything the page's filters and search show, loaded or not, and is there only
while some of it needs a category. **Categorize**, in the bar for selected rows,
takes those; a split transaction stands for its parts.

- The rules are Review's: transfers and whatever has a category are left alone,
  and what is applied counts as unseen (below, Saved Categories).
- A message says how many were categorized and how many are left and why.
- **Undo is the app's own here,** in the message and with Cmd/Ctrl+Z
  (`categorization-apply-suggestions`). As in Review, a suggestion undone is not
  made again for that transaction.
- Leaving Accounts before the answer comes changes nothing.

### Categorizing Automatically

Settings, AI suggestions, **Categorize new transactions automatically** (shown
while AI is on; off until turned on, for the whole budget) does what Categorize
does to each transaction bank sync adds, right after the sync and with no press
(L044):

- Only rows that sync added, and only then. Rows already here, rows typed or imported
  from a file, and rows that arrive as part of a decision in Review are left
  alone. With AI off, nothing is categorized.
- What gets no suggestion waits in Review. So does what the AI was not asked
  about because it stopped answering or the daily limit was reached; what it had
  answered by then is applied. Nothing is tried again by itself.
- A bank's first sync, and one after older history is loaded, add many rows at
  once. With this on, they all count as new, however old: the whole history is
  categorized until the daily limit, and the rest waits in Review, where
  Categorize all takes it on.
- A message says how many, with **See them**. Review lists them under
  **Categorized for you** (below) for 30 days, on every device.
- It counts as unseen (below, Saved Categories).

### Categorized for You

Above the queue, folded to its count, Review lists every category applied
without anyone seeing it in the last 30 days, on every device (L044, L062):
after a bank sync (above), by **Categorize** or **Categorize all** (in Review or
Accounts), and by a saved category as a bank transaction arrived. It is listed a
run at a time, and each row says why: "suggested by AI (model)", "from your
corrections" or "matches your rule". Each can be handled on its own:

| Key                  | Button       | Does                                               |
| -------------------- | ------------ | -------------------------------------------------- |
| `↑` `↓` (or `j` `k`) |              | Move the cursor                                    |
| Enter (or `c`)       | the category | Change the category; it leaves the list            |
| `a`                  | Looks right  | Keep it; it leaves the list, on every device       |
| `d`                  | Undo         | Take the category off; it waits in the queue again |

Each run also has **All N look right** and **Undo all N**.

- **Change counts as a choice**, as one made in the queue: two that agree save
  the payee's category (Saved Categories). The queue's Undo takes the change
  back to no category, not to the one applied before.
- **Looks right** is no choice: it only takes the row off the list.
- **Undo** takes the category off only where it is still the applied one. A
  saved category's rule still matches, so the queue then offers it again
  ("matches your rule"); Dismiss turns it down.
- A row whose category changed or was undone elsewhere leaves the list; acting
  on it then changes nothing and says so.
- **Saved categories** are listed when the bank sync that added them asks
  Review to look (whether or not Categorize new transactions automatically is
  on): an arrival whose category is the one the owner's rules set now. One
  typed in or imported from a file is not.
- Runs recorded before reasons were kept are listed without one.

### Suggestions From AI

Off by default, in Settings > General > AI suggestions. What is sent, to whom
and after which question: [INFERENCE.md](INFERENCE.md) (W11.2, L036).

- **When:** Review opens, or a sync changes transactions while it is open. The
  queue shows first and works meanwhile; suggestions appear as they come.
- **Order:** the owner's rules, then past corrections, then the model. A row a
  rule would categorize now is not sent: it offers the rule's category and says
  "matches your rule". A correction replaces a model's suggestion, and a
  category already set is never touched. Rules are looked at in the same round
  as the AI, so with AI off Review does not offer them, as before.
- **Which rows:** only those the server holds a bank record for, from a
  business; for Google, one the bank connection recognized. With "Ask about
  every bank transaction" on in Settings, any the bank named or described,
  except transfers matched between the owner's accounts. The rest say
  `? needs category`, as before.
- **No answer:** a row the model was unsure about, or gave five unusable answers
  for, is asked about again when the model or the list of categories changes.
- **Shown as** "suggested by AI", with the same Accept and Dismiss. Nothing is
  applied without Accept, Categorize or Categorize all, unless automatic categorizing is on. The answer must be one of the categories sent, or it
  is thrown away; merchant text can at worst cause a wrong suggestion.
- **New categories:** when none of the owner's categories fits, the AI may name
  one of the standard set (below) the budget does not have. Review lists these
  above the queue with the payees that would go in each. **Add** creates the
  category in its standard group and puts those transactions in it; Undo takes
  them out again and the category stays. Its name can be changed first; a name
  the budget already has uses that category instead. Adding or dismissing one
  leaves the others listed, and they are not asked about again until
  **Categorize** is pressed. **Dismiss** stops that category from
  being suggested again on this device. Nothing is ever added without a press:
  Categorize, Categorize all and automatic categorizing leave such rows alone.
  Never offered: one whose name, or a name that means the same, a category
  already has, hidden ones included (L053).
- **Few categories:** with fewer than eight visible spending categories, and
  something the AI passed on, a line above the queue says so and links to the
  standard set.
- **Dismissed** stays dismissed, also when the bank changes the transaction:
  the same category is not suggested for it again, by AI or by a rule.
  Accepting a suggestion or
  choosing another category uses it up too: clearing the category by hand later
  does not bring it back.
- **Asked again:** nothing is asked by itself about a row with a dismissed or
  undone suggestion. Pressing Categorize (a row, all, or chosen transactions in
  an account) asks again without the categories turned down for that row, so
  another of the owner's or a new one can come. Rows with different categories
  turned down are asked about in separate rounds.
- **What was on screen counts.** Accept and Dismiss, one row or many, send the
  category shown. If another suggestion has taken its place, that row is left as
  it is, and Review shows the new one and says so.
- **Stopped** (over a limit, unreachable, waiting for permission): one quiet
  line above the queue says why. Everything else works. With AI off there is no
  line, and suggestions from its rounds are withdrawn.
- **Kept** in the same feedback file as every suggestion, with the model and
  prompt version. So a dismissal holds on this device only: another device may
  show the suggestion, from the server's cache.
- Categories that are hidden, or in a hidden group, are neither sent nor
  suggested. A budget with over 300 visible ones is not sent, and Review says
  so. Two categories with the same name are never suggested.

Feedback is kept per signed-in person (`local` with no account, as in the Node
API without a server) for each budget,
in a file in the budget's folder on this device
(`categorization/<scope hash>.json`, ARCHITECTURE_LEDGER L014). It is not part
of the uploaded budget, so it does not sync and other devices do not see it,
and it is separate from the CLI's sidecar: corrections made in the CLI do not
suggest in the app, and the reverse.

### Saved Categories

Two choices for a payee that agree save its category (L043), so its next
transactions are categorized as they arrive, with no question to an AI.

- **What is saved** is the rule category learning makes, "payee is X, set the
  category". It shows under Rules, syncs, and can be changed or deleted there.
  Review says so when it saves one.
- **What counts as a choice:** a category picked in Review, a suggestion
  accepted there, or a category changed under Categorized for You. What Categorize or Categorize all applied does not count,
  nor does a part of a split.
- **Mixed payees get none:** the payee's latest five categorized transactions
  must all agree, whoever categorized them. Those Categorize applied are left
  out.
- **Undo** in Review takes the rule back, or gives it its old category, unless
  the rule was edited since.
- **Turned off** with Category Learning, for the whole budget or one payee
  (both on the Payees page).
- Editing a category in a transaction list learns as it did before: three of
  the payee's last five. That count cannot tell what Categorize applied.

Code: `packages/loot-core/src/server/categorization/` (ledger adapter,
storage, service, handlers) and
`packages/desktop-client/src/components/review/` (screen, row, split editor,
key legend).

## Run the CLI Workflow

From the repository root, install dependencies and build the CLI and API:

```sh
node .yarn/releases/yarn-4.17.1.cjs install --immutable
node .yarn/releases/yarn-4.17.1.cjs build --scope=@actual-app/cli
```

Use the CLI's existing Actual connection configuration: `ACTUAL_SERVER_URL`,
`ACTUAL_SYNC_ID`, and either `ACTUAL_SESSION_TOKEN` or `ACTUAL_EMAIL` with
`ACTUAL_PASSWORD_FILE` (the account you log in to Big Money with).
Encrypted budgets also need `ACTUAL_ENCRYPTION_PASSWORD_FILE`. Use a dedicated
CLI data directory via `--data-dir`; do not point it at an open desktop budget or
the sync server's own storage. See `actual --help` for current connection options.

```sh
node packages/cli/dist/cli.js categorize queue
node packages/cli/dist/cli.js categorize suggest --limit 20
node packages/cli/dist/cli.js categorize approve TRANSACTION_ID --category CATEGORY_ID
node packages/cli/dist/cli.js categorize approve TRANSACTION_ID
node packages/cli/dist/cli.js categorize reject TRANSACTION_ID
node packages/cli/dist/cli.js categorize history
node packages/cli/dist/cli.js categorize undo DECISION_ID
node packages/cli/dist/cli.js categorize recover
```

Global options such as `--data-dir` and `--format table` go before `categorize`.
The default JSON output retains the full suggestion/provenance fields. Every
command uses the existing exclusive budget lock and refreshes through the CLI
connection flow. This initial version requires the Actual server connection;
it is not a standalone offline editing interface. A model is entirely optional.

`queue` lists uncategorized transactions from open, on-budget accounts. It includes
split children but excludes split parents, transfers, starting balances, and
zero-amount entries. Category choices include visible income and expense categories:
a positive refund can legitimately belong to an expense category.

`suggest` never changes financial transactions. It first looks for two consistent,
still-valid approved corrections for the same payee, account, and direction of
money movement. Conflicting or subsequently changed examples cause abstention.
Otherwise it may ask the configured local model. Existing Actual rules continue
to operate normally; this module does not create automatic rules from model output.

`approve` applies one current suggestion or an explicitly chosen category. It
refuses to replace an existing category. A transaction fingerprint invalidates
suggestions when amount, date, payee, merchant, account, or import identity changes.
Approval records source, confidence, explanation, configured model, and prompt
version where applicable. Model confidence is uncalibrated; approved-example
confidence represents an exact heuristic match, not a statistical guarantee.

`reject` persists dismissal for the current transaction version. `undo` restores
the prior category only if the approved transaction still matches. `recover`
resumes journaled approval/undo after interruption, preserving conflicting manual
changes. Conflicts are recorded as terminal journal decisions so a fresh review
can proceed; recovery never retries those writes. Inspect conflicts before changing the ledger; API synchronization errors
may require another CLI invocation to finish pushing local ledger changes.

## Optional Local Model

Set the name of an already installed model and an OpenAI-compatible local chat
completion endpoint:

```sh
export ACTUAL_LOCAL_MODEL='YOUR_INSTALLED_MODEL_WITH_VERSION_TAG'
export ACTUAL_LOCAL_MODEL_URL='http://127.0.0.1:11434/v1/chat/completions'
node packages/cli/dist/cli.js categorize suggest --limit 10
node packages/cli/dist/cli.js categorize suggest --limit 10 --retry
```

Only literal loopback HTTP addresses (`127.0.0.1` or `[::1]`) are accepted, with
the exact `/v1/chat/completions` path. Credentials, redirects, query strings, and
cloud endpoints are rejected. There is no cloud fallback or model download.

Inputs contain a bounded merchant label, direction, and up to 200 visible
categories; notes, email bodies, credentials, account IDs, transaction IDs, and
exact amounts are not sent. Merchant/category text is data, not instructions.
Responses must contain exactly `category_id`, `confidence` in [0,1], and a short
`reason`; unknown categories, extra keys, malformed JSON, and tool calls are
rejected. Null category means abstention. Requests time out after 15 seconds and
responses are capped at 32 KiB. Large taxonomies are deferred rather than truncated.

Unavailable or invalid inference becomes a persisted `retry` entry, with bounded
exponential backoff and a five-attempt automatic limit. Running `suggest` again
processes eligible work; `--retry` overrides the delay/exhaustion and retries model
abstentions. Explicitly rejected suggestions stay rejected. There is no background
inference daemon in this slice; it can be invoked periodically by W8's future job
runner. Rules, queue inspection, manual corrections, and undo work with no model.

## Persistence and Integration Contract

Code lives in `packages/cli/src/categorization/`:

- `types.ts`: transaction/category inputs, suggestion provenance, journal, and
  the small ledger/persistence/model interfaces.
- `actual-ledger.ts`: adapter to existing Actual API reads/category updates.
- `review.ts`: re-exports the shared engine from
  `packages/loot-core/src/shared/categorization/review.ts` (queue, learning,
  suggestions, approval/rejection/undo, batches, and recovery). State
  validation is shared too (`state.ts`).
- `storage.ts`: versioned atomic feedback sidecar, scoped to server URL, sync ID
  and the signed-in person's user ID (not their financial profile; PROFILES.md).
- `model.ts`: loopback-only structured local inference.

The sidecar lives below the CLI cache metadata directory, uses owner-only file
permissions, and is replaced atomically under the existing CLI lock. It holds
IDs, decisions, fingerprints, suggestions, and retry state, not raw email bodies
or bank credentials. Its contents and the CLI budget cache are **not encrypted**
by Actual's budget E2EE. Protect the local filesystem and include feedback in
backups. It is local to this CLI cache and does not yet synchronize across devices. Each
person signed in with the CLI on a device has their own file; the CLI refuses
to categorize when the server cannot confirm who is signed in. A file from
before this scope is claimed once by the first person to open it: it is
renamed for them, copied, and kept as `….claimed-<scope>` (never read again). The CLI
says so on stderr, and tells anyone else who opens it afterwards that the
earlier feedback went to the first person. An older CLI run on the same device
after the claim writes a new unscoped file, which the next person to open
feedback with this CLI claims.
Corrupt/unsupported state fails closed rather than silently forgetting decisions.

W2 should retain stable transaction IDs and respect user-assigned categories on
refresh. The existing Actual importer is smoke-tested to preserve approvals and
avoid duplicates for matching imported IDs. Identity-changing imports and new
provider projection paths need their own integration coverage before claiming the
same guarantee. W6 must supply profile-scoped storage before multi-user deployment.

The app's review screen (above) runs the shared engine in the budget worker,
not this Node module. It keeps budget scope, fingerprint checks, the journal
and explicit approval; calls are serialized in the worker instead of the CLI's
file lock.

## Editing categories

Settings, Categories lists the owner's categories by group, above the standard
set (`components/settings/categories/`): add a category or a group, rename in
place, move to another group of the same kind, hide, show and delete. Budget
links to it as "Edit categories". It uses Budget's own mutations, so one with
transactions or budgeted money asks where they go, and Undo takes a change back.
The income group can be renamed but not hidden or deleted.

## The standard set

Settings > Categories shows the owner's categories beside one short standard
list (`loot-core/src/shared/categorization/standard-set.ts`), with a suggested
destination for each, matched by name only. The owner changes a destination,
keeps a category as it is, or leaves a standard one out. Nothing is written
until Apply (`categorization-apply-standard-set`), which is one change with one
undo.

- The first category meant for a standard one becomes it and keeps its ID,
  notes and goals. The others are merged into it, as when a category is deleted
  with a transfer: transactions, rules and budgeted amounts follow; notes and
  goals do not. Income has no budgeted amounts moved (tracking budgets).
- A budget has one income group, so income entries go there. Groups left empty
  are removed. Starting Balances is never offered.
- Once more than half of the set is present, entries that are missing are taken
  as left out on purpose and are not ticked.
- Corrections that Review learned for a merged category (per device) do not
  follow it.

## Creating a category from a menu

Menus that categorize transactions (the transaction table, bulk edit, splits,
Review, the phone's picker, closing an account, and a rule's "set category")
offer to create the typed name when no category has it. Menus that look
categories up or move budgeted money do not: `canCreate` is off by default.

- Enter picks the best match. The offer is highlighted only when nothing
  matches.
- A standard category with that name, or one that means the same, is offered
  first if the budget has nothing for it, and goes in its standard group. Any
  other name asks for a group, with the likeliest first.
- A name is taken whatever its case, spacing or punctuation, in any group. For
  a hidden category the menu says so instead of offering it.
- Undo takes back the choice, then the category.
- Once made, a message offers to rename it: the menu fills in a standard
  category's name, and a typed one may have a slip.
- In the transaction table and Review, the menu also leads to "Edit categories".

## Validation and Remaining Work

```sh
node .yarn/releases/yarn-4.17.1.cjs workspace @actual-app/cli test
node .yarn/releases/yarn-4.17.1.cjs typecheck
# Typecheck emits workspace files; rebuild runtime bundles before the smoke test.
node .yarn/releases/yarn-4.17.1.cjs build --scope=@actual-app/cli
node --experimental-strip-types packages/cli/scripts/verify-categorization.mjs
```

The smoke script uses a disposable copy of the committed synthetic budget and
cleans it after the engine process exits. It verifies real category approval,
clearing on undo, correction-based suggestions, and idempotent reimport with
approved categories retained. It never connects to the personal server or a model.

Unit fixtures exercise explicit-decision precedence, refunds, conflicting examples,
restarts, rejected/stale suggestions, interrupted writes, recovery, scope isolation,
malformed model output, payload limits, loopback enforcement, and offline retry.
These are behavior/safety fixtures, **not a measured accuracy benchmark for a real
local model**. Model-specific accuracy/abstention evaluation remains open until a
model and representative labeled dataset are selected. Keep such data separate
from personal budgets and report coverage as well as accuracy.

App checks: `yarn workspace @actual-app/core exec vitest --run src/shared/categorization src/server/categorization`
(engine and the worker service against a real budget database) and
`yarn workspace @actual-app/web exec vitest --run src/components/review`.

Known limits of the app queue: across devices, last-writer-wins sync can
overwrite a category chosen offline elsewhere (see Explicit choices win). A
split is written before its parts'
decisions are journaled, so an interruption between the two leaves an
ordinary split with uncategorized parts (shown in the queue) that the queue
cannot join back. Renaming or merging a payee changes the fingerprint, so
earlier corrections stop counting toward suggestions and their undo is
refused. Feedback entries are never pruned.

Remaining integration work: W8 periodic inference dispatch, local-model
suggestions in the app, shared/synchronized feedback (including between the CLI
and the app), and evaluation against the user's selected local model. W3.1
(review without AI) is delivered by the app screen and the CLI; W3 as a whole
is not complete.
