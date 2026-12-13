# 2026-12-12 — Typecheck: stop tsc-strict clobbering tsgo's build info (`claude/typecheck-build-order`)

- **Workstream/branch:** repo tooling; `claude/typecheck-build-order`, from
  main b85b42706.
- **Problem:** GitHub's typecheck failed intermittently, e.g. on #97
  (d6b605dee): `@actual-app/api: utils.ts(1,50): error TS2306: File
  '…/loot-core/src/shared/util.ts' is not a module`, with
  `@actual-app/web` typechecking at the same moment.
- **Cause:** each package's `typecheck` ran `tsgo -b && tsc-strict`.
  `tsc-strict` runs classic `tsc --noEmit` on the project, and for a
  composite project `tsc` still writes `.tsbuildinfo`, in a format tsgo
  cannot read. So after a package's own typecheck, every dependent's
  `tsgo -b` saw it as out of date ("output file … .tsbuildinfo does not
  exist", "generated with version '6.0.3'") and rebuilt it; lage runs two
  dependents at once (`concurrency: 2`), so two processes wrote the same
  declarations while one of them read them. The lage `^typecheck` order
  was already right: every package that references loot-core depends on it.
- **Change:** the six packages that run `tsc-strict` now pass
  `--composite false --incremental false`, so it checks without writing
  build info and the dependents' `tsgo -b` treat the package as up to date.
- **Checks:** after `@actual-app/core` typecheck, api's
  `tsgo -b --verbose --dry` reported loot-core out of date before the change
  and up to date after; same for cli after api's typecheck. After a full
  `yarn typecheck`, every package reports all referenced projects up to
  date. A strict-only error (implicit `any` in a strict loot-core file)
  still fails `typecheck` (TS7006). `yarn typecheck` clean.
- **Remaining:** `tsgo -b` in sync-server still emits its `build/` output
  during typecheck (the known "typecheck overwrites the sync-server build"
  gotcha); not changed here.
