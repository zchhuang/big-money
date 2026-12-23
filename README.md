# Big Money

Your money, in view. A local-first personal finance app for bringing accounts,
spending, recurring expenses, and investments into one place.

![Wealth page: net worth over the past year, with assets, debts and recent changes](docs/screenshots/wealth.png)

<sub>Every name and figure in these screenshots is invented.</sub>

## A Look Inside

### Budget

Whether the month is on track once the bills still due are paid, and where the
money went.

![Budget page for one month: spending so far against the budget and a usual month, bills still due, and spending by category](docs/screenshots/budget.png)

The table puts each category's last months beside this one, and marks the months
that went over.

![Budget table: six past months of spending per category next to this month's budgeted, spent and left](docs/screenshots/budget-table.png)

### Accounts

Every account and transaction in one list, grouped by kind and by day.

![Accounts page: balances by kind on the left, all transactions by day on the right](docs/screenshots/accounts.png)

### Portfolio

What the investments are worth against what was put in, and every holding across
brokers.

![Portfolio page: value over time against money put in, each account, and a table of holdings](docs/screenshots/portfolio.png)

### Wealth in detail

| What it's made of                                                                                                  | What moved it                                                                                 |
| ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| ![Net worth split into cash, investments, property, cards and loans by month](docs/screenshots/wealth-made-of.png) | ![Chart of what raised and lowered net worth in one month](docs/screenshots/wealth-moved.png) |

### Expected payments

![Schedules page: what is still to pay this month and the payments coming up](docs/screenshots/schedules.png)

### On a phone

![Wealth, Budget and Portfolio at phone width](docs/screenshots/phone.png)

## Plaid Sandbox Setup

For this fork's bank-connector setup, run `bash bin/setup-plaid-sandbox.sh` from
the repository root. It guides you through Plaid account/key setup, keeps secrets
local, and validates a disposable Sandbox connection before enabling Plaid.
See [PLAID.md](docs/big-money/PLAID.md) for prerequisites and the remaining connection workflow,
and [ROADMAP.md](docs/big-money/ROADMAP.md) for workstreams and milestones.

Big Money is an independent, customized fork of Actual Budget. It is under active
construction: account connectors, optional local-model categorization, portfolio
features, profiles, and a new interface are separate workstreams. See
[ROADMAP.md](docs/big-money/ROADMAP.md) for scope and completion criteria.

## Run Locally

Use Node.js and the repository-pinned Yarn version. From the repository root:

```sh
node .yarn/releases/yarn-4.17.1.cjs install --immutable
node bin/setup-plaid.mjs
node --env-file=.env.plaid .yarn/releases/yarn-4.17.1.cjs start:server-dev
```

Open `http://127.0.0.1:5006`. Set up your server password or use the demo with
sample data. Plaid is optional and disabled until configured; see
[PLAID.md](docs/big-money/PLAID.md) for credentials, supported data products, and current gaps.

## Development

- [Agent guidance](AGENTS.md)
- [Workstreams and milestones](docs/big-money/ROADMAP.md)
- [Plaid setup and storage](docs/big-money/PLAID.md)
- [Product context](PRODUCT.md)
- [Brand identity and compatibility](BRAND.md)

Run Yarn commands from the repository root. Use `typecheck`, `lint`, and the
relevant workspace tests before publishing changes. Keep credentials, personal
budgets, and test/demo data separate.

## Support

Use the [Big Money repository](https://github.com/zchhuang/big-money) for this
fork's code and support. Big Money releases and feature status are independent
of Actual Budget. For how the inherited engine works, see
[Actual's documentation](https://actualbudget.org/docs/); it describes upstream
Actual, not this fork's hosting or product guarantees.

## Credits and License

Built on [Actual Budget](https://github.com/actualbudget/actual), originally by
James Long and its contributors. The original [MIT license](LICENSE.txt) and
package/dependency notices remain in effect. Big Money is an independent project
and is not an official Actual Budget release.
