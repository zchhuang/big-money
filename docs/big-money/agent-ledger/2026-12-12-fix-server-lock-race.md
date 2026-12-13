# 2026-12-12 — Server lock: no deadlock when two start at once (`claude/fix-server-lock-race`)

- **Scope/branch:** `claude/fix-server-lock-race`, from main a2e6069df. A
  standalone fix ahead of W8.2 M2, at the coordinator's request, for a flaky
  `server-lock.test.ts` on main (2bb0cf001: both children answered `busy`).
- **Cause:** `tryAcquireServerLock` set `locking_mode = EXCLUSIVE` before
  `BEGIN EXCLUSIVE`. In exclusive locking mode a connection keeps every lock
  it takes, including the SHARED lock it takes on the way to EXCLUSIVE. When
  two contenders arrived together, each held SHARED while waiting for the
  other's to go, so both busy waits ran out and nobody got the folder. A
  longer busy wait would not help: neither ever lets go. Under load the two
  test children overlapped often enough to hit it. In production
  `acquireServerLock` retries, so the cost was a delay, not a failure.
- **Fix:** take the exclusive lock in normal locking mode (a loser drops all
  its locks between retries), then switch to exclusive locking mode while
  holding it, so the lock survives the commit until the connection closes.
  `tryAcquireServerLock` takes an optional `contentionWaitMs` (default 250 ms
  unchanged), used by the test.
- **Test:** a new case races two worker threads (SQLite locks apply between
  connections of one process too) 300 times, released together by
  `Atomics`, and asserts exactly one winner every round. Against the old
  order it failed 3 runs out of 3. With the fix: 10 runs out of 10 pass with
  every core busy with CPU burners, and a 1,000-round harness had 1,000
  single winners (it had 14 rounds with none before).
- **Docs:** none changed; BACKUP.md and L024 describe the lock's behavior,
  which is unchanged. Release note `fix-server-lock-race.md`.
