# 2026-12-18 — Add a phone from the Mac and iPhone apps (claude/bark-url-hidden-chars)

W10 (alerts), phone delivery.

## Why

The owner could not add their iPhone in Settings → Phone notifications. The
server log showed `POST /alerts/channels` refused with `invalid-app-url`: the
push URL was fine, but the app sends `window.location.origin` as where a tap
opens Big Money, and in the Mac and iPhone apps that is not an http(s) address.
A first guess (an invisible character in the paste) was wrong; its fix is kept
because a pasted URL can still carry one.

## Changes

- `loot-core/server/financial/alerts.ts`: `addAlertChannel` sends the
  server's own address as `appUrl` when the app's is not http(s). The server
  serves the web app, so a tap opens it there.

- `alerts/delivery/bark.ts`: `parseBarkTarget` removes whitespace, soft
  hyphens, zero-width characters, word joiners and byte-order marks before
  reading the URL or key. Neither a URL nor a device key holds any of them.

## Checks

- New loot-core test (`capacitor://localhost`, `app://actual`, `file://`,
  `null`: each sends the server's address) failed before the change and
  passes after: 11 passed.

- New service test (four targets with invisible characters, a line break and
  a no-break space; each push reaches the right device key) failed before the
  change with `invalid-bark-target` and passes after.
- Alerts suites: 11 files, 177 passed, 2 expected fail. Typecheck and lint
  clean.
- Not exercised: adding a phone from the real Mac and iPhone apps. If the Mac
  app reaches the server at `localhost`, a tap on the phone opens `localhost`,
  which the phone cannot reach; the iPhone app uses the server's own address.
