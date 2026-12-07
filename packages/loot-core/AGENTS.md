# loot-core — Agent Guide

Loaded when you work in `packages/loot-core/` (workspace name
`@actual-app/core`). Repo-wide rules are in the [root guide](../../AGENTS.md).

This is the platform-agnostic core: business logic, the budget database, and
calculations. It builds for both browser and Node.

- **Platform-specific code uses conditional exports.** Resolution happens at
  build time through the `exports` field in `package.json`. Do not import
  another platform's module (`.api`, `.electron`) directly.
- **Use the logger, not `console`.** The `prefer-logger-over-console` lint rule
  enforces this here.
- **Layout:** `src/server/` (budget engine and database), `src/shared/`
  (utilities used by server and clients), `src/platform/` (per-platform
  implementations), `src/types/` (type definitions — check here before adding
  a new type).
- **Check the environment when a test fails.** Node tests use
  `vitest.config.ts`; browser tests use `vitest.web.config.ts`.

```bash
yarn workspace @actual-app/core run test
```
