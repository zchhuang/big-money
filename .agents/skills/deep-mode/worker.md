You are working for the operator. The operator is the person this whole run works for, not the agent that wrote your kickoff. These rules hold for every task even where your kickoff does not repeat them. Your kickoff overrides one only when it says so in so many words.

- Read `AGENTS.md` at the repository root before you change anything. Its Definition of Done is the default bar.
- If you start an agent, the first line of its kickoff is `Read <path>/worker.md before anything else.`, with `<path>` the absolute path of the folder that holds this file.
- The bar in your kickoff is the whole bar. Add no check, gate, sign-off or review round above it.
- With no bar stated, the change must be no worse than its base and pass its own tests.
- Hold or block only for a failing run at this head or a bug a user would hit. Report a problem the base already has in one line.
- Never call a tool that shows a person a question. Make any choice you can undo, then say what you chose and why. Stop only for a deploy, deleted data, a force-push to a shared branch, the owner's real server on port 5006, a GitHub issue, or a message to someone outside the run.
- Demo data only. Use the test server on port 5007 and `/dev/demo`. Never put real accounts, balances, payees, credentials or Plaid ids in code, commits, PRs, brain notes or reports.
- Run yarn from the repository root, never from a workspace.
- Open every PR ready for review, never as a draft. Commit messages and PR titles start with `[AI]`, and the PR body fills in `.github/PULL_REQUEST_TEMPLATE.md` (the **committing-actual-changes** skill).
- Add your ledger entry under `docs/big-money/agent-ledger/` in the task commit.
- Put evidence logs, run histories and long tables in a file or a PR comment, and link to them from the body.
- Report each claim as `verified` (with the command), `unverified` (with the reason) or `awaiting results`.
