# 2026-12-15 — Deploys update the Mac app too (claude/deploy-mac-app)

W8. The owner uses the real server through the Mac app, which carries its own
screens, so a server-only deploy left the two on different versions.

- `bin/big-money-server/mac-app.mts`: after the server has moved (or an `undo`),
  builds the app in a copy of the release, checks its signature, and swaps it
  into `/Applications`. Only when an app is installed and its version differs.
- The copy matters: packaging rebuilds native modules for Electron, and the
  server needs the ones built for Node.
- A failed app build does not undo the server; the old app stays and `deploy`
  tries again.
- Corrects [server-manager](2026-12-15-server-manager.md): that change had 16
  tests, not 17.

Checks: 3 new tests in `bin/__tests__/big-money-server.test.ts`. Trial on the
owner's Mac: see the pull request.
