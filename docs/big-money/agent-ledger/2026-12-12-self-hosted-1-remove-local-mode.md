# 2026-12-12 — Self-hosted PR 1: no budgeting without a server (`claude/self-hosted-1-remove-local-mode`)

- **Workstream/branch:** self-hosted migration, PR 1 of 4;
  `claude/self-hosted-1-remove-local-mode`, from main 7c712fb2c.
- **Decisions (coordinator):** remove the screens and modes only; the
  internal `'no-server'` status and its branches go in PR 1b, with an unknown
  server read as offline. The desktop e2e drops its local-mode tests now and
  is rewritten against a server in PR 3. On the web the server is the page
  origin; `REACT_APP_BIG_MONEY_SERVER_URL` stays for the desktop app; the Node
  API and local budgets are untouched (PR 2 offers the upload).
- **Changes:**
  - Removed `ConfigServer`, `ServerURL`, `DevLocalMode` (`/dev/local`,
    `/dev/server`), `WelcomeScreen` ("Try the demo"), and local mode
    (`isLocalModeAllowed`, `shouldReturnToAccountServer`). Signed in, `/`
    is always the account home; the budget list loses its local-mode Import
    and Create test file buttons; the server menu loses Change server URL.
  - loot-core: nobody is signed in while the app has no server
    (`subscribe-get-user`); the old `did-bootstrap` flag no longer counts as
    signed in, so a device left in local mode gets Log in.
    `get-did-bootstrap` and the null server URL are gone.
  - The backend points at the app's server as it starts (`initApp`), before
    any handler runs: on the web the page origin comes in the worker's init
    message; the desktop backend is built with the same
    `REACT_APP_BIG_MONEY_SERVER_URL` as its window (`vite.desktop.config`)
    and `desktop-electron/server.ts` passes it in. Addresses are compared
    normalized (`shared/server-url.ts`: case, default port, trailing
    slash). Switching servers drops the session, keys and last budget of
    the old one (`forgetSession`, shared with sign-out), so its token is
    never sent anywhere. The log-in screens show the error screen when the server
    does not answer.
  - Desktop e2e: `onboarding.test` and `settings.test` deleted, with the
    page-model methods and `bootstrap-page.ts`; `navigation-security` waits
    for Log in or the error screen instead of `/config-server`, its security
    assertions unchanged.
  - Docs: desktop-client guide, USER_ACCOUNTS (decision 8, milestone 6),
    ARCHITECTURE_LEDGER, CATEGORIZATION, the review-actual-pr skill.
- **Checks:** fail-first `auth/app.test.ts` (a device with `did-bootstrap`
  and no server was signed in) and `accountServer.test.ts` (the build URL
  overrode the origin); typecheck and lint clean; `yarn test --no-cache`
  lage success 10, failed 0; e2e 166 passed; full VRT in docker 165 passed,
  1 skipped, no screenshot changed; by hand in Playwright's Chromium, the
  removed routes land on Sign up signed out and on the budget signed in.
  Desktop e2e not run: it needs native modules rebuilt for Electron.
  Review round: `e2e/account-server.test.ts` (a signed-in browser that
  stored another server sends nothing there and gets Log in; red on the
  previous build) and a `set-server-url` unit test (the old token survived
  a switch; red before `forgetSession`). Second round: `main-init.test.ts`
  (`initApp` with another stored server and a token sends nothing with the
  token, red when `initApp` ignores its server; the same server spelled
  with a slash or `:443` keeps the session, red with an exact comparison),
  `shared/server-url.test.ts`, and the e2e test checks it records the
  backend's own requests.
- **Remaining:** PR 1b (`'no-server'` status), PR 2 (upload offer), PR 3
  (desktop app onto the server, desktop e2e run for real, and bring back
  the Electron export-download test deleted with `settings.test.ts`), PR 4.
