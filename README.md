# Big Money

Big Money is a local-first personal finance app. See what changed your net
worth, how much you can spend after upcoming bills, and how your investments
compare with what you put in.

This independent fork of [Actual Budget](https://github.com/actualbudget/actual)
keeps its budgeting engine, storage, and sync. Big Money adds its own interface,
net worth and portfolio views, and a review queue for bank changes. Plaid is
the optional bank connector. You can also enter transactions or import files.

[Try the demo](#try-the-demo) · [How we build with AI](#how-we-build-with-ai) · [Contribute](CONTRIBUTING.md) · [Security](SECURITY.md)

![Wealth page: net worth over the past year, with assets, debts and recent changes](docs/screenshots/wealth.png)

<sub>The screenshots show an invented household. The demo generates different sample data.</sub>

## Try the demo

Use a desktop with Git and [Node.js 24.22.1](.nvmrc). Clone the repository,
then run the demo from its root.

```sh
git clone https://github.com/zchhuang/big-money.git
cd big-money
node bin/demo.mts
```

Leave port 5007 free. Each run builds the current commit in a temporary
checkout, so uncommitted changes stay out of the demo. Allow a few GB of
free space and an internet connection for dependencies and Playwright's
Chromium. The launcher starts a local server and opens **Test Budget** in a
separate browser window. Open **Budget** to explore spending by category,
or **Portfolio** to inspect sample holdings.

On Linux, the desktop must allow sandboxed Chromium and have its browser
libraries installed. If your system restricts downloaded browsers, use
`node bin/demo.mts --chrome` with an installed Google Chrome that your
system allows. This skips the Chromium download and still uses a fresh
profile. Keep the browser sandbox enabled.

The demo uses a disposable local account. You need no bank login, API key,
or AI subscription. Keep real financial data out of it. Close the window or
press Ctrl+C in the terminal to stop the server and discard the demo data.

## How we build with AI

When a new month began, Budget Check said some categories were fine before
anyone had set a budget. [Follow the fix](docs/big-money/engineering-workflow.md)
through the decision, regression test, and screenshots. See how the project
adapts pstack workflows and how an independent reviewer checks an agent's work.

## A look inside

### Budget

See where the money went and whether you can cover the bills still due.

![Budget page for one month: spending so far against the budget and a usual month, bills still due, and spending by category](docs/screenshots/budget.png)

Compare each category with the last six months. The table marks months when
spending went over budget.

![Budget table: six past months of spending per category next to this month's budgeted, spent and left](docs/screenshots/budget-table.png)

### Accounts

See your accounts grouped by type and your transactions grouped by day.

![Accounts page: balances by kind on the left, all transactions by day on the right](docs/screenshots/accounts.png)

### Portfolio

Compare the current value of your investments with what you put in across brokers.

![Portfolio page: value over time against money put in, each account, and a table of holdings](docs/screenshots/portfolio.png)

### Wealth in detail

| What it's made of                                                                                                  | What moved it                                                                                 |
| ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| ![Net worth split into cash, investments, property, cards and loans by month](docs/screenshots/wealth-made-of.png) | ![Chart of what raised and lowered net worth in one month](docs/screenshots/wealth-moved.png) |

### Expected payments

![Schedules page: what is still to pay this month and the payments coming up](docs/screenshots/schedules.png)

### On a phone

![Wealth, Budget and Portfolio at phone width](docs/screenshots/phone.png)

## Run your own copy

Big Money is under active development. Read the [security guidance](SECURITY.md)
before using financial data. For local development, follow the
[test server instructions](CONTRIBUTING.md#run-the-app-for-development).
For a container build, see [Docker setup](docs/big-money/DOCKER.md).

For a local development server that keeps its data, start in the repository
root with ports 5006 and 3001 free. Keep the server off the public internet.
Use a separate checkout and browser profile for testing.

```sh
node .yarn/releases/yarn-4.17.1.cjs install --immutable
node bin/setup-plaid.mjs
node --env-file=.env.plaid .yarn/releases/yarn-4.17.1.cjs start:server-dev
```

Open [Big Money](http://127.0.0.1:5006). The first account you create owns
the server. The setup script creates a private configuration file and a
storage key. Plaid stays off until configured. For simulated bank connections,
read the [Plaid prerequisites and limitations](docs/big-money/PLAID.md) and run
`bash bin/setup-plaid-sandbox.sh`.

## Get involved

- [Report a bug or suggest a feature](https://github.com/zchhuang/big-money/issues/new/choose)
  with invented examples. [Report security problems privately](SECURITY.md).
- [Contribute a change](CONTRIBUTING.md) or read the [agent instructions](AGENTS.md).
- Compare the [changelog](CHANGELOG.md) with the [roadmap](docs/big-money/ROADMAP.md)
  to see what has shipped and what is planned.
- See the [product brief](PRODUCT.md) and [brand guide](BRAND.md) for design decisions.

## Credits and license

James Long and the Actual Budget contributors built the original project.
Big Money retains the [MIT license](LICENSE.txt) and
[third-party notices for agent workflows](.agents/THIRD_PARTY_NOTICES.md).
Big Money publishes [its own releases](https://github.com/zchhuang/big-money/releases).
The [sponsor links](.github/FUNDING.yml) support Actual Budget.
