# 2026-12-12 — CI: Electron rebuilds no longer reach the test jobs' node_modules cache (`claude/ci-native-module-cache`)

- **Workstream/branch:** CI tooling; `claude/ci-native-module-cache`, from
  main 9487fa966.
- **Problem:** the `test` job (check.yml) sometimes failed at once:
  sync-server's vitest exited "No test files found" after
  `node_modules/argon2/build/Release/argon2.node: cannot open shared object
  file: No such file or directory` (`ERR_DLOPEN_FAILED`, from
  `argon2.cjs:6` → node-gyp-build). Seen on PR 100 (twice), 102, and the
  branches `w2-3-replace-m2` and `w8-2-backup-restore-0acf11`.
- **Cause:** the setup action caches `**/node_modules` under
  `yarn-v1-<os>-<node>-<yarn.lock hash>` and skips `yarn install` on a hit.
  Electron PR's `build (ubuntu-24.04)` job uses the same action, so the same
  key, and its packaging (`beforePackHook`) force-rebuilds better-sqlite3,
  bcrypt and argon2 for Electron, x64 then cross-compiled arm64, into
  `node_modules/*/build/Release`. GitHub scopes caches per PR and no entry
  exists for main, so on a PR's first run whichever job finishes first saves
  the entry. When the Electron job won, later `test` jobs in that PR restored
  an arm64 Electron `argon2.node`; node-gyp-build prefers `build/Release`
  over the package's prebuilds, and glibc reports a wrong-architecture
  library as "cannot open shared object file". The e2e "Functional Desktop
  App" job (`yarn rebuild-electron`) does the same in its container.
- **Evidence:** PR 102's Electron job log: "Cache not found" for the key at
  02:01, "Rebuilt better-sqlite3, bcrypt, and argon2 with x64!" (02:06) and
  "…with arm64!" (02:08), "Cache saved with key: yarn-v1-Linux-…" at
  02:09:40; PR 102's failing `test` job restored that key at about 02:20. The
  host-version cache entries for PRs 100 and 102 are about 17 MB larger than
  the others (364–365 MB against 348 MB). In docker (linux/amd64), argon2
  loads from its prebuild, and fails with that exact message once an arm64
  `argon2.node` sits in `build/Release`.
- **Change:** the setup action takes `cache-key-suffix` (appended to the
  node_modules key); Electron PR's build and e2e's Functional Desktop App
  pass `electron`, so they keep their own cache.
- **Checks:** the edited YAML parses; `yarn lint:fix` clean. Workflow
  behaviour is awaiting this PR's CI (Electron job should miss and save
  `…-electron`; `test` restores the plain key).
- **Remaining:** entries already saved by an Electron job stay in their PR's
  cache scope (PR 100's 364 MB entry, for one) until the lockfile changes or
  they are deleted (`gh cache delete <id>`); not deleted here.
