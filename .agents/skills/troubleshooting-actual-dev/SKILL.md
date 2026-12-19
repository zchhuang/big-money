---
name: troubleshooting-actual-dev
description: Use when a build, test, typecheck, lint, or import fails in this repo (Big Money / Actual Budget), when the dev server will not start or the browser hits ERR_INSUFFICIENT_RESOURCES, or when you need the exact command to run one test, debug a test, clear the lage cache, or build one package. Trigger on phrases like "the build is failing", "tests behave weirdly", "type errors", "can't resolve import", "how do I run just this test", "yarn not found", "build for production".
---

# Troubleshooting and dev commands

Run every yarn command from the repository root. If `yarn` is not on PATH, use
`node .yarn/releases/yarn-4.17.1.cjs <command>`.

## Running and debugging tests

```bash
yarn test                                  # all packages via lage (cached, parallel, --continue)
yarn test:debug                            # no cache, for debugging
yarn workspace @actual-app/core run test   # one package
yarn e2e                                   # Playwright, web
yarn e2e:desktop                           # Electron e2e (full build first)
yarn workspace @actual-app/web run playwright test accounts.test.ts
yarn workspace @actual-app/web run playwright test --headed --debug accounts.test.ts
```

Visual regression tests have their own skill: `running-vrts`.

Unit tests sit beside the source or in `__tests__/`, named `.test.ts`,
`.test.tsx`, or `.spec.js`. Vitest globals are available.

## Building

```bash
yarn build:browser   # web
yarn build:desktop   # Electron
yarn build:api
yarn build:cli
yarn build:server    # sync server (builds the browser first)
```

## When something fails

**Something in the running app (bank sync, AI suggestions, backups, a 500)**

Read the server's log first: `docs/big-money/LOGS.md`. A development server
prints the same lines in its terminal.

**A test copy opens in the owner's browser**

Starting the web app opens a tab in this Mac's default browser, where the owner
may be using the real one, even signing in to a bank. Start yours with
`BROWSER=none` (`BROWSER=none yarn start:test-server`), or `--no-open` when you
run Vite yourself, and open it in your own browser. A web port with no server
behind it shows "What answered at this address is not a Big Money server".

**Tests behave unexpectedly**

1. Clear the lage cache: `rm -rf .lage`.
   After adding a sync-server migration, also clear Vitest's transform cache:
   `rm -rf node_modules/.vitest-cache`. A cached `src/migrations.ts` keeps the
   old migration list, so the test database silently lacks the new schema.
2. Check the environment. Vitest uses `vitest.config.ts` (node) or
   `vitest.web.config.ts` (browser); Playwright uses `playwright.config.ts`.
3. `yarn test` uses `--continue`, so every package runs even after one fails.
   Read the whole output for the first real failure.

**Type errors**

1. `yarn typecheck` shows all of them (project references; checks every package).
2. Look for an existing type in `packages/loot-core/src/types/`.
3. Narrow with `satisfies`, not `as`.

**Lint errors**

`yarn lint` to check, `yarn lint:fix` to fix. All rules, including the custom
`actual/*` ones (`no-untranslated-strings`, `prefer-trans-over-t`,
`prefer-logger-over-console`, `typography`), are in `.oxlintrc.json`.

**Imports will not resolve**

1. Check `tsconfig.json` path mappings.
2. Check the package's `exports` field, especially `loot-core`, where
   platform-specific modules resolve at build time.
3. Do not import `.electron` or `.api` modules directly.
4. `desktop-client` uses absolute imports.

**Build failures**

1. Clean output: `rm -rf packages/*/dist packages/*/lib-dist packages/*/build`.
2. Reinstall: `yarn install`.
3. Check versions: Node.js >=22 (`.nvmrc` pins v24.22.1), Yarn ^4.9.1.
4. Native modules (`better-sqlite3`, `bcrypt`) need `gcc`, `make`, and `python3`.

**Dev server**

- `yarn start` builds the plugins-service worker and the loot-core browser
  backend, then serves Vite on port 3001. `yarn start:test-server` adds a sync
  server on port 5007 with throwaway data in `.local-data/test-server`; use it
  for demo data and testing. Port 5006 is the owner's real server: never start,
  stop, or test on it (`docs/big-money/SERVER.md`). All storage is SQLite; no
  external services are needed.
- The Vite dev server serves many unbundled modules. If the browser hits
  `ERR_INSUFFICIENT_RESOURCES`, run `yarn build:browser` and serve
  `packages/desktop-client/build/` with the headers
  `Cross-Origin-Opener-Policy: same-origin` and
  `Cross-Origin-Embedder-Policy: require-corp`.

**Git hooks**

The pre-commit hook runs `nano-staged` (oxfmt + oxlint, configured in
`.nano-staged.json`) through Husky. Run `yarn prepare` once after install to set
it up. The post-merge hook runs `yarn install` when `yarn.lock` changes and
fails if `yarn` is not on PATH; run the install yourself in that case.

## Upstream resources

- Contributor docs: https://actualbudget.org/docs/contributing/
- Upstream issues: https://github.com/actualbudget/actual/issues
