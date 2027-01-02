# Security

## Report a vulnerability privately

Use [GitHub's private vulnerability form for Big Money](https://github.com/zchhuang/big-money/security/advisories/new).
Sign in to GitHub if prompted. Keep suspected data exposure, access control
failures, and leaked credentials out of public issues and pull requests.

Include the affected version or commit, platform, what you observed, and
the expected behavior. Explain the impact. Give the smallest reproduction
you can using invented data and accounts you control.

Do not send budget files, bank statements, unfiltered logs, personal details,
tokens, passwords, encryption keys, or provider identifiers. If you exposed
a credential, revoke or rotate it with the provider before reporting the issue.
Removing the public text alone leaves the credential active.

## Before using financial data

Big Money is under active development. Treat the demo and development servers
as test environments. Keep them off the public internet. Use a separate
browser profile, invented data, and disposable credentials for testing.

- [Plaid](docs/big-money/PLAID.md) uses an external service. Test with Sandbox
  credentials only. Enabling production products can incur charges.
- [Assistant access](docs/big-money/ASSISTANT_ACCESS.md) is optional. A read
  key lets an assistant retrieve budget information. The assistant's provider
  can receive the information it reads.
- Review [backups and recovery](docs/big-money/BACKUP.md) before relying on
  a budget. Keep a separate backup and test that you can restore it.

Big Money has [its own releases](https://github.com/zchhuang/big-money/releases).
Check the [changelog](CHANGELOG.md) for changes to this fork.
