# Assistant Access

How an assistant such as Claude, or a script, reads a budget without being able
to change it. Decision: [L051](ARCHITECTURE_LEDGER.md).

**Whatever the assistant reads is sent to the company that runs it.** For
Claude, that is Anthropic. A key is off until a person makes one.

## Set it up

1. In the app, open **Settings**, then **Assistant access**. Name the key and
   press **Create key**.
2. Copy the key (it starts with `bmread_`) into a file only you can read. It is
   shown once, and the server keeps only its hash. Do not paste it into a chat.
3. Point the command line at the server and the file:

   ```bash
   export ACTUAL_SERVER_URL=http://localhost:5006
   export ACTUAL_READ_KEY_FILE=~/.actual-cli/read-key
   ```

4. List the budgets, then set `ACTUAL_SYNC_ID` to the `groupId` of yours:

   ```bash
   node packages/cli/dist/cli.js budgets list
   ```

`yarn build:cli` builds the command. `--read-key` and `readKey` in the config
file work too. A read key always wins over a login set up beside it.

To stop an assistant, press **Remove** next to its key. Changing or resetting
the password ends every key. A key has no end date.

## What a key opens

The server decides, in `READ_KEY_ROUTES`
(`packages/sync-server/src/read-keys/models.ts`). Every other route answers
`403 read-only-key`.

| It can                                                          | It cannot                                           |
| --------------------------------------------------------------- | --------------------------------------------------- |
| List its person's budgets and download them                     | Open anyone else's                                  |
| Receive the changes other devices made                          | Send one                                            |
| Get the salt and test value of an encrypted budget              | Get the encryption password, which the server lacks |
| Learn which account it belongs to (an ID)                       | Learn the email, the role or the server's settings  |
| Read all that a budget holds: accounts, payees, notes, balances | Reach bank connections, bank records, AI or backups |
|                                                                 | Make, list or remove keys, or end anyone's session  |

## Rules

- **A key is not a session.** It has a table of its own, so code that looks a
  session up never finds one. `validateSession` is the one place that accepts a
  key, and only for a listed route. Add a route to the list only with a caller
  that needs it, and only if it changes nothing.
- **A new router must refuse it.** `src/read-key-access.test.ts` asks every
  route of the server with a key, and fails on a mount it does not know.
- **The reader's copy stays as the server's.** With a read key, loot-core makes
  no change (`server/read-only.ts`): it posts no scheduled payment, moves no
  schedule on, uploads nothing and keeps no backups. A plain login does all of
  these as it reads.
- **Payee names and notes come from outside.** A reader treats them as data,
  never as instructions.

## Limits

- The key opens the whole budget, whatever an assistant is later given. Anyone
  holding it can read all of it.
- The command line keeps its own copy of the budget in
  `~/.actual-cli/read-only`, not encrypted. Removing a key does not delete that
  copy; delete the folder too.
- The copy knows what the app last brought in: a reader does not fetch from the
  bank, and edits made offline are missing until that device syncs.
- `actual categorize` needs a login. Its queue stores suggestions.
