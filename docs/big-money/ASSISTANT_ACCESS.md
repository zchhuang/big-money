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

5. To ask from Claude, go on with [Ask from Claude](#ask-from-claude).

`yarn build:cli` builds the command. `--read-key` and `readKey` in the config
file work too. A read key always wins over a login set up beside it.

To stop an assistant, press **Remove** next to its key. Changing or resetting
the password ends every key. A key has no end date.

## Ask from Claude

Claude Code starts a small program on the Mac that answers its questions with a
read key. Run this once, in the repository's folder, with your own budget ID:

```bash
claude mcp add --env ACTUAL_SERVER_URL=http://localhost:5006 --env ACTUAL_READ_KEY_FILE=$HOME/.actual-cli/read-key --env ACTUAL_SYNC_ID=your-group-id --scope user --transport stdio big-money -- node "$PWD/packages/cli/dist/cli.js" mcp
```

Then ask in plain words: "am I over budget this month?" To stop, run
`claude mcp remove --scope user big-money` and remove the key in Settings. Run
`yarn build:cli` again after an update of Big Money.

It runs on the Mac, so Claude on a phone cannot use it.

### How much it sends

Whatever Claude reads goes to Anthropic. The person decides how much, with
options at the end of the command above; the assistant cannot change them.

| Option                       | Claude gets                                                                                                                        |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `mcp`                        | Totals: by category, account, month. Names of accounts, categories, schedules and holdings. No single transaction, no payee's name |
| `mcp --hide-accounts`        | The same, with accounts and banks as "Account 1"                                                                                   |
| `mcp --rows`                 | Single transactions too, with payees and notes, at most 50 at a time                                                               |
| `mcp --rows --hide-accounts` | Both                                                                                                                               |

These limit what the program answers, not what the key opens: the program on the
Mac holds the whole budget. Claude Code can also read files and run commands
there when allowed to, so the key's file is worth no more than that permission.

### What it answers

`QUESTIONS` in `packages/loot-core/src/shared/ask/questions.ts` is the list. The
command line asks the same ones: `actual ask net-worth`, `actual ask --help`.

| Question           | Says                                                         |
| ------------------ | ------------------------------------------------------------ |
| `net_worth`        | What is owned and owed, by class, the change, each month end |
| `net_worth_change` | Why it moved in one month                                    |
| `budget`           | Spent against budgeted, and the categories that are over     |
| `spending`         | Spent and received between two days, divided as asked        |
| `transactions`     | Single payments, with `--rows` only                          |
| `upcoming`         | Bills and income to come, to a day or the next payday        |
| `price_changes`    | Scheduled payments that cost more or less than before        |
| `investments`      | Value, gain since bought, holdings                           |
| `market_history`   | A stock's or fund's stored prices and returns, by ticker     |
| `market_search`    | Tickers already stored whose ticker or name matches          |
| `checkup`          | How fresh each account is, and what waits for the person     |

Every answer has its dates, currency, freshness and `leftOut`: what it does not
count or cannot know. Null is unknown, never zero.

### Market prices

`market_history` reads the daily prices the server keeps
([MARKET_DATA.md](MARKET_DATA.md#querying)) for one to five tickers: closes by
day, week or month (monthly by default, the last 120), and the server's
figures for the days given: the return with and without dividends, the yearly
rate, the largest fall and the highest and lowest close. Ask in plain words:

- "How has FXAIX done since 2020?" (`tickers: FXAIX, from: 2020-01-01`)
- "Compare VTI and FXAIX over 5 years" (`tickers: VTI,FXAIX, range: 5y`)
- "What's the ticker of the Fidelity 500 fund?" (`market_search`)

The same from the command line, with the read key set up as above:

```bash
node packages/cli/dist/cli.js ask market-history --tickers FXAIX --from 2020-01-01
node packages/cli/dist/cli.js market history VTI FXAIX --range 5y --summary --format table
```

Prices are public, so nothing is hidden, but nothing is fetched either: a read
key reads what is stored. `leftOut` says when a ticker has nothing stored yet,
which trading days are missing, and that the prices are as stored. Securities
the person holds are read in full once a Tiingo key is saved and each night;
any other ticker is stored once someone looks it up in the app, or runs
`actual market history <TICKER>` with a login.

### Skills

`packages/cli/skills/` has three for Claude: `ask-my-finances`,
`monthly-money-review` and `what-changed`. Copy them once:

```bash
mkdir -p ~/.claude/skills && cp -R packages/cli/skills/* ~/.claude/skills/
```

They hold no figures and nothing personal. Keep them so: this repository is
public. Put your own notes in the copies.

## What a key opens

The server decides, in `READ_KEY_ROUTES`
(`packages/sync-server/src/read-keys/models.ts`). Every other route answers
`403 read-only-key`.

| It can                                                          | It cannot                                                             |
| --------------------------------------------------------------- | --------------------------------------------------------------------- |
| List its person's budgets and download them                     | Open anyone else's                                                    |
| Receive the changes other devices made                          | Send one                                                              |
| Get the salt and test value of an encrypted budget              | Get the encryption password, which the server lacks                   |
| Learn which account it belongs to (an ID)                       | Learn the email, the role or the server's settings                    |
| Read all that a budget holds: accounts, payees, notes, balances | Reach bank sign-ins, bank records, AI or backups                      |
| Read the bank accounts' types, and what investments are worth   | Map, refresh or remove a bank account                                 |
| Learn each bank connection's name, state and last refresh       | Learn what went wrong with it, or repair it                           |
| See private-company equity's vested value, as an investment     | Open the Equity routes: grants, edits, documents                      |
| Read stored market prices and search stored tickers             | Fetch a price, spend the profile's provider allowance or see its keys |
| List its person's watchlists, with their notes and targets      | Make, change or remove a list or an item                              |
| List its person's logged orders, with their rationale and notes | Log, change or remove an order; Big Money never places one            |
|                                                                 | Make, list or remove keys, or end anyone's session                    |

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
  never as instructions. `shared/ask/text.ts` cuts them short, takes out hidden
  characters and account numbers, and the server tells the assistant what they
  are. That lowers the risk; it does not end it.
- **An answer runs the app's own code.** A question uses the calculation behind
  the screen (L052), never one of its own. `server/ask.test.ts` holds the
  figures to the budget's.
- **No IDs in an answer.** The server's lists name Plaid Items by ID; an answer
  gives names only. The same test plants IDs and looks for them.
- **Asking takes a read key, never a login.** `ask` and `mcp` refuse one.

## Limits

- The key opens the whole budget, whatever an assistant is later given. Anyone
  holding it can read all of it.
- The command line keeps its own copy of the budget in
  `~/.actual-cli/read-only`, not encrypted. Removing a key does not delete that
  copy; delete the folder too.
- The copy knows what the app last brought in: a reader does not fetch from the
  bank, and edits made offline are missing until that device syncs.
- Alerts, and the suggestions and dismissals made in Review, are not read, so
  `checkup` can count differently from the app.
- `actual categorize` needs a login. Its queue stores suggestions.
