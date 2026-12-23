# Undo and Redo in Big Money

How each change a person can make is taken back, on a computer and on a phone.
Audited 2026-12-18 against `main` at `e58726ae0` (after #199). Review's choices
moved onto the app's undo the same day, as the owner decided (below).

## How undo works

- **The app's undo stack** is Actual's, in `loot-core/src/server/undo.ts`. A
  handler registered as `mutator(undoable(fn))` records the CRDT messages it
  writes; `undo` writes the old values back and `redo` the new ones. It keeps
  the last 20 changes, for the open budget, on this device, until the app
  reloads. A change from another device is not on it.
- **Keys:** Cmd/Ctrl+Z undoes and Cmd/Ctrl+Shift+Z redoes, on the web and in
  the Mac app (`desktop-client/src/index.tsx`). In a text field the field's own
  undo runs instead. The review lane's `z` is the same undo.
- **The Undo message** (`useUndo().showUndoNotification`) says what changed,
  with an Undo button that calls the same `undo`. It shows at every width; one
  shows at a time and goes once anything is undone or redone. On a phone it is
  the only way to undo: Actual has no shake or gesture, and Big Money adds
  none.
- **Redo needs nothing in between.** Since this audit, a change that is not on
  the stack (a bank sync, a change from another device) ends what can be
  redone, so redo cannot write old values over it. Undo is
  unchanged and still reaches the changes before it.
- **Work outside the tables:** a step can carry an action as well as CRDT
  messages (`appendUndoAction` in `undo.ts`); undo runs it after writing the
  old values back, redo after the new ones. Review uses it for its journal
  (the file of choices it learns from, `categorization/journal-undo.ts`), so
  undoing a choice also stops it counting, and a dismissed suggestion comes
  back. It reaches only the budget and person it was recorded for.
- **Own undo:** transfers and refunds keep their own Undo, because they are on
  the Big Money server, not in the budget file. Their Undo buttons reach only
  what was done on that visit.
- **Server-side changes** (on the Big Money server: bank connections, equity,
  alerts, backups, AI settings, read keys) are not in the budget file, so the
  app's undo cannot reach them. Each has its own way back, a confirmation, or
  is a setting you change back.

## The audit

Undo and Redo are the keys on a computer. Phone is what a phone offers.
"Message" means an Undo message after the change.

### Budget, categories and transactions

| Action                                             | Undo             | Redo | Phone                       | Why not / notes                                                                   |
| -------------------------------------------------- | ---------------- | ---- | --------------------------- | --------------------------------------------------------------------------------- |
| Budget an amount, copy, averages, templates        | Yes              | Yes  | Message                     | Computer shows no message for one amount (#149)                                   |
| Add to budget (suggested amounts, `set-amounts`)   | Yes, as one step | Yes  | Message                     |                                                                                   |
| Starter budget (standard set)                      | Yes, as one step | Yes  | Message                     | Notes and budget goals added are not taken back                                   |
| Categories and groups: add, rename, move, delete   | Yes              | Yes  | Message on delete           | Manage categories (#192) shows a message for each change                          |
| Transactions: add, edit, delete, merge, bulk edit  | Yes              | Yes  | Message on delete and bulk  | One field edited on a phone shows no message                                      |
| Money owed (#196): mark, repaid, not owed          | Yes              | Yes  | Message (new)               | Fixed here: the phone had no way back                                             |
| Payees: rename, merge, Rename all, suggested names | Yes              | Yes  | Message                     | Automatic tidy-up is not undoable (nobody pressed anything); its note has an Undo |
| Rules: edit, delete                                | Yes              | Yes  | Message on delete           | Adding a rule is not undoable (Actual)                                            |
| Saved filters: create, update                      | No               | No   | None                        | Actual's choice; delete is undoable                                               |
| Recurring (schedules): add, edit, skip, post, end  | Yes              | Yes  | Message                     | Dismissing a found pattern is a synced preference, undoable                       |
| Accounts: add, rename, reopen, move                | Yes              | Yes  | None                        |                                                                                   |
| Account types and portfolio rows: drag into order  | Yes              | Yes  | None                        | Synced preferences; drag back on a phone                                          |
| Close or unlink an account                         | No               | No   | None                        | Actual's: closing has its own steps (transfer, reopen); unlinking stops sync      |
| Tags, notes, dashboards, custom reports            | Yes              | Yes  | Message where Actual has it | Notes typed in a field use the field's undo                                       |
| Synced preferences (budget-wide settings)          | Yes              | Yes  | None                        |                                                                                   |
| Theme, Late mode, other device settings            | No               | No   | None                        | Settings on this device, not in the budget; change them back                      |

### Review (#198)

| Action                                       | Undo                     | Redo | Phone                      | Why not / notes                                                                            |
| -------------------------------------------- | ------------------------ | ---- | -------------------------- | ------------------------------------------------------------------------------------------ |
| Queue: categorize, keep, split, Ask AI apply | Yes (z, Cmd+Z)           | Yes  | Message                    | The journal follows: an undone choice no longer counts. A split is joined back in one step |
| Accept in an account's table                 | Yes                      | Yes  | Message                    | New: a row with a suggestion takes it in place                                             |
| Categorize from an account (apply suggested) | Yes                      | Yes  | Message                    |                                                                                            |
| Add a standard category from the queue       | Yes                      | Yes  | Message                    |                                                                                            |
| Categorized for you: Undo (d)                | Yes (Cmd+Z puts it back) | Yes  | Undo button                |                                                                                            |
| Categorized for you: Looks right (a)         | Yes                      | Yes  | None                       |                                                                                            |
| Categorized for you: Change                  | Yes, as one step         | Yes  | None                       | The category and the choice it records                                                     |
| Categorizing on arrival, bank sync           | No                       | No   | Review lists it, with Undo | Nobody pressed anything; Cmd+Z must take back the person's last change                     |
| Transfers: decide, combine                   | Review's own, this visit | No   | Undo button                | Categorize both and Delete both have no Undo                                               |
| Refunds: decide, pick what it pays back      | Review's own, this visit | No   | Undo button                |                                                                                            |

### On the server

| Action                                    | Undo | Phone | Way back today                                 | Recommendation                                                        |
| ----------------------------------------- | ---- | ----- | ---------------------------------------------- | --------------------------------------------------------------------- |
| Link a bank, refresh, load history        | No   | Same  | Remove the connection                          | Nothing: these only add                                               |
| Remove a bank connection                  | No   | Same  | Link again                                     | Has a confirmation. Nothing more                                      |
| Add to budget (map new account)           | No   | Same  | "Take back" on the same screen                 | Nothing: it has its own Undo                                          |
| Map, unmap, replace an account            | No   | Same  | Unmap; replacement has its own Undo            | Nothing                                                               |
| Equity (#199): add or edit company, grant | No   | Same  | Edit again                                     | Nothing                                                               |
| Equity: remove a company                  | No   | Same  | Add it again by hand                           | Has a confirmation. Nothing more                                      |
| Equity: remove a grant                    | No   | Same  | Add it again; its documents are gone           | **Owner:** add a confirmation (one click deletes grant and documents) |
| Equity: remove a document                 | No   | Same  | Upload it again                                | **Owner:** add a confirmation                                         |
| Budget alerts and phone alert settings    | No   | Same  | Change the setting back                        | Nothing                                                               |
| Phone alert channel: remove, new key      | No   | Same  | Add the channel again; set the key up again    | **Owner:** add a confirmation to Remove and New key                   |
| Alerts: mark read, dismiss                | No   | Same  | None                                           | Nothing                                                               |
| Read keys: make, remove                   | No   | Same  | Make a new key; whoever used the old one stops | **Owner:** add a confirmation to Remove                               |
| Server backups: turn on or off, save key  | No   | Same  | Change it back; a replaced key is gone         | **Owner:** add a confirmation to replacing the key                    |
| AI settings                               | No   | Same  | Change them back                               | Nothing                                                               |
| Sign in, sign out, password, invites      | No   | Same  | —                                              | Nothing                                                               |

No server-side Undo button was added: each removal either deletes for good on
the server (a grant's documents, a key) or already has its own way back, so the
safe option is a confirmation, which changes how the screen behaves and is the
owner's call.

## Open decisions for the owner

1. Confirmations on the removals marked **Owner** above.

Decided 2026-12-18: Review's changes are on the app's own undo and redo, so
Cmd+Z and Cmd+Shift+Z work the same everywhere. That settled the three Review
questions this audit had open ("Change" as one step, which change Cmd+Z takes
first, and redo in Review). `categorization-undo` stays for the CLI and older
clients.
