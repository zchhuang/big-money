# Contributing to Big Money

Use the [Big Money issue forms](https://github.com/zchhuang/big-money/issues/new/choose)
for reproducible bugs and feature requests. Check [open pull requests](https://github.com/zchhuang/big-money/pulls)
before starting work. For a suspected vulnerability, [report it privately](SECURITY.md).

**Everything you put in an issue, commit, or pull request is public.** Reproduce
the problem with invented data. Leave out personal budgets, statements, logs,
credentials, and bank identifiers, including Sandbox IDs. For an import bug,
make a tiny file with fictional rows that trigger the problem.

## Run the app for development

Use the Node.js version in [`.nvmrc`](.nvmrc). Run commands from the repository
root in a POSIX shell. The examples use the bundled Yarn.

```sh
node .yarn/releases/yarn-4.17.1.cjs install --immutable
BROWSER=none node .yarn/releases/yarn-4.17.1.cjs start:test-server
```

Keep ports 5007 and 3001 free. Use a separate browser profile and open
[the test server](http://127.0.0.1:5007). On a fresh server, sign up with a
fictional email and a disposable password. On later runs, sign in to the same
account.

To load sample data, open the budget name and choose **Switch file**. Once
**Files** appears, visit [the demo route](http://127.0.0.1:5007/dev/demo).
If you leave a budget open, the app reopens that budget instead.

The test server stores data in `.local-data/test-server` between runs. Plaid and
backups are off. Keep real budgets and credentials out of this environment.

## Submit a change

1. Fork the project and create a branch from the latest `main`. Keep the change
   focused on one problem. See the [roadmap](docs/big-money/ROADMAP.md) for
   planned work and the [architecture ledger](docs/big-money/ARCHITECTURE_LEDGER.md)
   for existing decisions.
2. Read the [project guide](AGENTS.md) and any relevant package guides.
   For a bug, add a [regression test](.agents/guidelines/testing.md) that fails
   before the fix. Exercise the changed behavior with invented data.
3. Run the relevant workspace tests, type checks, and lint. For example, these
   commands check the Budget Check page and the repository.

   ```sh
   node .yarn/releases/yarn-4.17.1.cjs workspace @actual-app/web test BudgetCheckPage.test.tsx
   node .yarn/releases/yarn-4.17.1.cjs typecheck
   node .yarn/releases/yarn-4.17.1.cjs lint
   ```

4. Add a [release note](.agents/skills/writing-release-notes/SKILL.md) in
   `upcoming-release-notes/`. Update any documentation the change affects.
5. Open a pull request against `zchhuang/big-money:main`. Explain the problem,
   your decision, how to reproduce it, and what you tested. For visible changes,
   include [before and after screenshots](.github/agents/pr-and-commit-rules.md#visual-proof-for-anything-a-user-can-see)
   with the same invented data and viewport.

## If you use a coding agent

Name the tool in your pull request. Follow the [agent rules](.github/agents/pr-and-commit-rules.md),
including the `[AI]` prefix on agent-authored commits and pull request titles.
Add a [change record](docs/big-money/agent-ledger/README.md). Humans decide
whether to file issues. Agents must never open them.
