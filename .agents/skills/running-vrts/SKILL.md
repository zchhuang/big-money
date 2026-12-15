---
name: running-vrts
description: Use whenever adding, updating, regenerating, running, or debugging visual regression tests (VRTs) / screenshot tests in the Actual Budget repo — including phrases like "add a VRT", "add a screenshot test", "update the snapshots", "regenerate the VRT screenshots", "the VRT is failing", "yarn vrt", "vrt:docker", and any time a UI change needs screenshot coverage. VRT snapshots must be generated inside the Linux docker image (never on the host) and snapshot updates must be scoped to the changed test only — getting either wrong produces snapshots CI ignores or rewrites every screenshot in the repo.
---

# Running VRTs (Visual Regression Tests) in actualbudget/actual

VRTs are ordinary Playwright e2e tests in `packages/desktop-client/e2e/*.test.ts` that call:

```ts
await expect(target).toMatchThemeScreenshots();
```

`toMatchThemeScreenshots()` is a custom matcher defined in
`packages/desktop-client/e2e/fixtures.ts`. `target` is a `Page` or a `Locator` —
**prefer a tight locator** (e.g. a popover or panel) over the whole page to
reduce noise from charts and data.

## Key mechanics

- **No-op without `VRT=true`.** In a plain e2e run the matcher passes
  immediately, so `yarn workspace @actual-app/web run playwright test <file> -g "<name>"`
  verifies the interaction flow cheaply without needing snapshots — always do
  this first.
- **With `VRT=true`, each call captures three themes** (`auto` i.e. light,
  `dark`, `midnight`), producing numbered snapshots:
  `<file>.test.ts-snapshots/<Describe>-<test-name>-N-chromium-linux.png`.
  One test with 2 assertions → 6 PNGs.
- **Masking:** elements with `data-vrt-mask="true"` are masked out of
  screenshots. Use it for volatile content (real dates, version numbers).
- **Diff tolerance is strict:** `maxDiffPixels: 5`, `threshold: 0.05`
  (`packages/desktop-client/playwright.config.ts`).
- **Snapshots are Linux-only.** Committed snapshots end in
  `-chromium-linux.png` and must be generated inside the Playwright docker
  image. A host run on macOS writes `-chromium-darwin.png`, which CI ignores.

## Writing a new VRT

Import from the local fixtures, not `@playwright/test`:

```ts
import { expect, test } from './fixtures';
```

Patterns to copy:

- Date-picker popover VRT: `e2e/transactions.test.ts` ("by date").
- Report VRTs: `e2e/reports.test.ts`.
- Tests use the demo budget (`ConfigurationPage.createTestFile()`: sign in as
  the run's owner, then `/dev/demo`), whose data is pinned (date ranges show
  2016), so snapshots are largely date-stable.
- Popovers render with a `[data-popover]` attribute — a good screenshot
  locator.
- Page models live in `e2e/page-models/`.

## Generating snapshots locally (docker)

Run all yarn commands from the repo root.

1. Build what the server serves, and the server (an e2e build keeps the
   `/dev/demo` route):

   ```sh
   REACT_APP_NETLIFY=true yarn build:browser --skip-translations
   yarn workspace @actual-app/sync-server build
   ```

2. Start a fresh app server on the host, over HTTPS (the app needs a secure
   context). The container runs with `--network host`: on Linux use
   `127.0.0.1`; on macOS/Windows it cannot reach the host's loopback, so use
   the LAN IP (`ipconfig getifaddr en0` on macOS). Make a self-signed
   certificate for it in a scratch directory, then (background it; ready when
   `https://<HOST>:5106/health` answers):

   ```sh
   ACTUAL_HTTPS_KEY=<key.pem> ACTUAL_HTTPS_CERT=<cert.pem> \
     E2E_SERVER_HOSTNAME=<HOST> E2E_SERVER_PORT=5106 \
     node packages/desktop-client/e2e/server/start-server.mjs
   ```

   Each run claims the server (`e2e/global-setup.ts` signs up its owner), so
   stop it (SIGTERM removes its data) and start a fresh one for every run.
   The portfolio tests (`e2e/portfolio*.test.ts`) need a second server of
   their own, started the same way on another port with
   `E2E_SERVER_FINANCIAL=1`, and `E2E_PORTFOLIO_START_URL` pointing at it in
   the docker command; without it they do not run.

3. Run the Playwright docker image directly. The `bin/run-vrt` wrapper passes
   `-it`, which fails without a TTY, so in an agent shell invoke docker
   yourself:

   ```sh
   docker run --rm --network host -v "$(pwd)":/work/ -w /work/ \
     mcr.microsoft.com/playwright:v1.61.1-jammy /bin/bash -c \
     "E2E_START_URL=https://<HOST>:5106 yarn vrt --update-snapshots=changed -g '<test name>' <file>.test.ts"
   ```

   Give the mode (`=changed`): a bare `--update-snapshots` takes the next
   argument as its mode and fails when that is a file name.

   Pin the image tag to the repo's Playwright version (`@playwright/test` in
   `packages/desktop-client/package.json` — currently 1.61.1 →
   `v1.61.1-jammy`). The equivalent user-facing wrapper is
   `yarn vrt:docker --e2e-start-url https://<HOST>:5106 --update-snapshots`.

4. **Always scope `--update-snapshots`** with `-g`/file args to the new or
   changed test only — an unscoped update rewrites every screenshot in the
   repo.

5. Verify by re-running the exact same command **without**
   `--update-snapshots`; it must pass.

6. Optionally Read one generated PNG to sanity-check it shows the intended UI,
   then commit the test + PNGs (commit messages need the `[AI]` prefix — see
   the committing-actual-changes skill).

## Fallback without docker

There is no CI fallback in this fork: the `/update-vrt` workflow was removed
with the other upstream-only workflows, because it needs a token this repo does
not have. Generate snapshots with docker, or say in the PR that they are
missing.
