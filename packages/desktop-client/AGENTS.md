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

## App search and links

A new page or setting needs its name and other words for it in
`components/appSearch/useSearchDestinations.ts`; a setting also needs an
`anchor` (`components/settings/settingsAnchors.ts`). `bigmoney://` links are in
[APP_LINKS.md](../../docs/big-money/APP_LINKS.md).

## Find (⌘F)

`components/find/Find.tsx` goes to the page's first `common/Search` field, so a
page with a long list needs one: rows out of view are not on the page to be
found. Do not bind ⌘F on a page.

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
yarn workspace @actual-app/web run playwright test accounts.test.ts
yarn workspace @actual-app/web e2e
```

The app opens on Log in or Sign up, which need the sync server: run
`yarn start:test-server` and open localhost:5007 (never 5006, the owner's real
server; see [SERVER.md](../../docs/big-money/SERVER.md)). Right after signing in, the
account home (`components/manager/AccountHome.tsx`) makes the first budget
("My budget"), opens a single budget, or lists several; any other visit to it
shows the list. `yarn start` alone (port 3001) has no server and shows an
error. For demo data, sign in and open `/dev/demo` (dev and e2e builds only):
it makes the demo budget, saves it on the server and opens it. There is no
budgeting without a server: on the web the server is the page's origin
(`subscribe/accountServer.ts`).

Every e2e run starts its own sync servers on temporary data, signs up one
owner, and has each test sign in and open `/dev/demo`
(`ConfigurationPage.createTestFile()`), which ends on the budget table
(`/budget/table`); `e2e/accounts-auth.test.ts` gets an
unclaimed server of its own. [README.md](README.md#e2e-tests) has the details,
including VRT runs in docker.
