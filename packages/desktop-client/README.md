Actual on the web

## E2E tests

E2E (end-to-end) tests use [Playwright](https://playwright.dev/). Every run talks to a Big Money sync server, as the app always does.

### How a run is set up

`yarn e2e` starts what it needs (`playwright.config.ts`):

- three sync servers (`e2e/server/start-server.mjs`), each on a temporary data directory that is removed when the run ends:
  - the app server on `E2E_PORT` (default 5106). `e2e/global-setup.ts` claims it by signing up one owner with a password made for this run, which reaches the test workers only through their environment. Each test signs in as that owner and opens `/dev/demo`, which makes the demo budget, saves it on the server and opens it (`ConfigurationPage.createTestFile()`).
  - the accounts server on `E2E_PORT + 100`, left unclaimed for `e2e/accounts-auth.test.ts`, whose first sign-up claims it.
  - the portfolio server on `E2E_PORT + 200`, for `e2e/portfolio*.test.ts`, `e2e/watchlists.test.ts` and `e2e/trade-orders.test.ts`, claimed by the same owner. `E2E_SERVER_FINANCIAL=1` turns its financial store on with invented Plaid credentials and a key made for the run (nothing is sent to Plaid: no connection is ever made), and its tests open `/dev/demo?portfolio=1`, which also loads the invented fixture brokerage. The other servers keep Plaid off, so Bank Sync and Alerts look as they do without it. The fixture route exists only on a server with `NODE_ENV` `test` or `development`.
- without `E2E_USE_BUILD`: `yarn start` (Vite on 3001), which the servers proxy in development mode. It builds the sync server first.
- with `E2E_USE_BUILD=1`: the servers serve the prebuilt `build/`, as CI does. Build both first:

```sh
REACT_APP_NETLIFY=true yarn build:browser --skip-translations
yarn workspace @actual-app/sync-server build
E2E_USE_BUILD=1 yarn e2e
```

`REACT_APP_NETLIFY=true` keeps `/dev/demo` in the production bundle; a normal production build has no such route. The servers turn off the request rate limit and the failed sign-in limit with `BIG_MONEY_TEST_ONLY_DISABLE_RATE_LIMIT=1`, because a run's parallel workers all sign in from one address at once. It works only on a server started with `NODE_ENV=test`, which `start-server.mjs` sets and no deployment does; the dev-mode server (`NODE_ENV=development`) keeps the failed sign-in limit.

### Against servers you started

`E2E_START_URL` points the run at an app server instead of starting one; it must be fresh, because the global setup claims it. `E2E_ACCOUNTS_START_URL` does the same for the accounts test, which is skipped without it, and `E2E_PORTFOLIO_START_URL` for the portfolio tests (a fresh server started with `E2E_SERVER_FINANCIAL=1`), which do not run without it.

```sh
E2E_SERVER_PORT=5106 node packages/desktop-client/e2e/server/start-server.mjs
E2E_START_URL=http://127.0.0.1:5106 yarn e2e
```

### Speed on a large budget

`e2e/accounts.speed.ts` fills a demo budget with 50,000 invented transactions (`e2e/large-budget.ts`) and prints how long the account pages take to open, scroll, edit and search, at normal speed and with the CPU slowed four times. It checks no limit and is not part of the suite: `E2E_SPEED` turns it on. Build first, as above, and compare two builds on the same machine with nothing else running. It takes about ten minutes; `E2E_SPEED_TRANSACTIONS` changes the number. `e2e/accounts-phone.speed.ts` does the same for the phone pages; add `accounts.speed` or `accounts-phone` to the command to run one of them.

```sh
E2E_SPEED=1 E2E_USE_BUILD=1 yarn workspace @actual-app/web run playwright test --project speed --reporter list
```

### Visual regression

Visual regression tests (also known as screenshot tests) check that the visual appearance of the product has not regressed. Each environment has slightly different colors, fonts etc. Mac differs from Windows which differs from Linux. In order to have a stable test environment for visual comparisons - you must use a standartised docker container. This ensures that the tests are always ran in a consistent environment.

Prerequisites:

- Docker installed

The container runs Playwright only; a fresh app server runs on the host, over HTTPS (the app needs a secure context, and the container reaches the host by its network address). Build the web bundle and the sync server as above, make a self-signed certificate, then start the server on the host's network address:

```sh
ACTUAL_HTTPS_KEY=/path/to/key.pem ACTUAL_HTTPS_CERT=/path/to/cert.pem \
  E2E_SERVER_HOSTNAME=<ip> E2E_SERVER_PORT=5106 \
  node packages/desktop-client/e2e/server/start-server.mjs
```

Then run the tests in the container against it. Restart the server before each run: the run claims it.

```sh
yarn vrt:docker --e2e-start-url https://<ip>:5106

    # To update snapshots (scope it with -g or file names):
    yarn vrt:docker --e2e-start-url https://<ip>:5106 --update-snapshots
```

Run manually:

```sh
docker run --rm --network host -v $(pwd):/work/ -w /work/ -it mcr.microsoft.com/playwright:v1.61.1-jammy /bin/bash

# Inside the container:
E2E_START_URL=https://<ip>:5106 yarn vrt
E2E_START_URL=https://<ip>:5106 yarn vrt --update-snapshots
```
