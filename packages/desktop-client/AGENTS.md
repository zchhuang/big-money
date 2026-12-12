# desktop-client — Agent Guide

Loaded when you work in `packages/desktop-client/` (workspace name
`@actual-app/web`). Repo-wide rules are in the [root guide](../../AGENTS.md).

This is the React UI for web and desktop, bundled with Vite.

## Design

Big Money has its own visual direction. The Night Shift theme and navigation
are implemented; the new workflow screens are not (see `DESIGN.md` section 0).
For any UI design, restyle, or review, follow
[Big Money Design Direction](../../AGENTS.md#big-money-design-direction): read
`PRODUCT.md` and `DESIGN.md`, and use the impeccable skill.

- Keep colors on the `theme.*` semantic tokens. Never hardcode hex values.
- Do not extend Actual's purple, navy sidebar, or light-first look into
  redesigned surfaces.

## React

- React Compiler (`babel-plugin-react-compiler`) auto-memoizes components.
  Omit manual `useCallback`, `useMemo`, and `React.memo` unless a non-compiled
  dependency needs a stable identity.
- One component per file. Do not define components inside other components.
- Use named imports from `react`, not `React.*`.
- Use absolute imports within this package.
- JSX: prefer `condition && <Component />`, and skip unnecessary curly braces.

## Text and numbers

- User-facing text goes through `Trans` (preferred) or `t()`. Regenerate
  string files with `yarn generate:i18n`.
- Wrap standalone financial numbers in `FinancialText`, or apply `styles.tnum`
  where wrapping isn't possible.

## Tests

- Unit tests sit beside the source as `.test.ts(x)`.
- E2E tests are Playwright files in `e2e/`, with page models in
  `e2e/page-models/`. Mobile tests end in `.mobile.test.ts`.
- Visual regression snapshots must be generated in Docker. Use the
  `running-vrts` skill; never update snapshots on the host.

```bash
yarn workspace @actual-app/web run playwright test accounts.test.ts --browser=chromium
yarn workspace @actual-app/web e2e
```

The app opens on Log in or Sign up, which need the sync server: run
`yarn start:server-dev` and open localhost:5006. Right after signing in, the
account home (`components/manager/AccountHome.tsx`) makes the first budget
("My budget"), opens a single budget, or lists several; any other visit to it
shows the list. `yarn start` alone (port 3001) has no server and shows an
error. For demo data, open `/dev/local` in a dev build: it switches to
budgeting without a server (`isLocalModeAllowed`), with the welcome screen and
"Try the demo"; `/dev/server` switches back and signs you out. Playwright runs
against a dev or test build get local mode on their own, so most e2e tests start there. The accounts e2e
test (`e2e/accounts-auth.test.ts`) explains how to run it against a server.
