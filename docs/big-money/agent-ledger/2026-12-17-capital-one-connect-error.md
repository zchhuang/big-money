# 2026-12-17 — An error page while connecting a bank (capital-one-connect-error)

- **Task:** while connecting Capital One, the owner got a page saying the server
  returned an error, with advice for developers. W1,
  `claude/capital-one-connect-error-aacb98`.
- **Cause:** not the bank, Plaid or the real server. An agent started a test
  copy with `vite --open false` during the sign-in. Vite reads that `false` as a
  path and opened `localhost:<port>/false` in the owner's browser. That port had
  no server behind it, so the status check got a web page (`parse-failure`).
- **Evidence:** the same command opened the same address, with the same words on
  it. Only a development build renders the advice. The real server's log shows
  the bank sign-in waiting normally, before and after.
- **Change:** `--open false` opens nothing (`viteOpenFalse`). The error screen
  tells a wrong address from a failing server, and a development copy says that
  it is one, and where. A test holds that Plaid is given no return address.
- **Docs:** PLAID.md said OAuth banks need `PLAID_REDIRECT_URI`; on the web they
  do not. The troubleshooting skill says to start test copies with
  `BROWSER=none`.
- **Not verified:** a Capital One sign-in to the end, which only the owner can
  do, and Plaid's Sandbox OAuth bank, which needs keys.
