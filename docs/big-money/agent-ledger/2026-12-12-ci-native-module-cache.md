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
- **Change:** the setup action takes `cache-variant`, placed before the OS
  in the node_modules key: `yarn-v2-<variant>-<os>-<node>-<hash>`, against
  `yarn-v2-<os>-<node>-<hash>` for every other job. Electron PR's build passes
  `electron-pack` (x64 then arm64 on the host), e2e's Functional Desktop App
  `electron-e2e` (x64 in its container). No key is a prefix of another, which
  matters because actions/cache restores a prefix match of the primary key
  when there is no exact one (GitHub docs, dependency caching reference,
  "Cache key matching": "If there is no hit, it searches for prefix-matches
  for `key`"), with `cache-hit` false; a suffix after the hash would have let
  the shared key restore an Electron entry and save it again. The version
  goes from v1 to v2 so entries already poisoned are never restored.
- **Review fix (same PR):** the first version appended the variant after the
  hash; review pointed out the prefix fallback above.
- **Checks:** the edited YAML parses; `yarn lint:fix` clean. Workflow
  behaviour is awaiting this PR's CI (the Electron and desktop e2e jobs
  should miss and save their own `yarn-v2-electron-…` keys, `test` the plain
  `yarn-v2-Linux-…` key).
- **Remaining:** old `yarn-v1-…` entries, poisoned ones included (PR 100's
  364 MB entry), are left for GitHub to evict; nothing restores them now.
