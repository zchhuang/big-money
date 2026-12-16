# Running Your Own Server on a Mac

How the owner's real server stays up, gets updates, and stays apart from
development. The tool is `bin/big-money-server/`; it needs macOS.

## Two servers

|         | Real server                                        | Test server                            |
| ------- | -------------------------------------------------- | -------------------------------------- |
| Address | `http://localhost:5006`                            | `http://localhost:5007`                |
| Code    | `~/BigMoney/current`, a built version of `main`    | Your checkout, reloading as you edit   |
| Data    | `~/BigMoney/data`                                  | `.local-data/test-server`              |
| Keys    | `~/BigMoney/server.env`                            | None; Plaid and backups are off        |
| Changes | Only with `deploy` (or nightly, if you turn it on) | On every save                          |
| Start   | By itself, at login and after a crash              | `yarn start:test-server` from the root |

Nothing you do in a checkout reaches the real server until a deploy. For demo
data, sign in on the test server and open `/dev/demo`. The test server uses
port 3001 as well, so one checkout runs it at a time.

## Commands

```bash
~/BigMoney/big-money status
~/BigMoney/big-money deploy
~/BigMoney/big-money undo
~/BigMoney/big-money nightly on 04:00
~/BigMoney/big-money nightly off
~/BigMoney/big-money restart
~/BigMoney/big-money logs
```

`stop` lasts until `start`, or until you log in again.

## What a deploy does

1. Finds the newest `main` and refuses it unless the checks in `check.yml`
   (tests, types, lint and a server build) ran on that commit and nothing on it
   failed. The browser and screenshot tests run on the pull request only.
   `deploy <branch>` takes another branch; `--skip-checks` skips the question.
   It also refuses a version that lacks a migration the running one has.
2. Copies the running version, checks out the new one in the copy, and builds
   it. The server keeps running, and a failed build changes nothing.
3. Stops the server, copies the data, and starts the new version. This is the
   only time it is offline: seconds, or longer when the server makes a backup
   before a migration ([BACKUP.md](BACKUP.md)).
4. If the new version does not answer, puts the old version **and the data
   from before** back. What the failed version wrote is kept in
   `~/BigMoney/data.failed-update` until the next failure.

5. Rebuilds the Mac app from the same version and replaces
   `/Applications/Big Money.app`, if it is there. This takes about 90 seconds.
   If the app is open, it quits and opens again. If this step fails, the server
   stays on the new version, the old app stays, and `status` says so; `deploy`
   tries again.

The version before is kept for `undo`; a second `undo` returns to the newer one. `undo` keeps today's data, so it refuses
when the last update changed how data is stored; restore a backup then.

**Nightly** runs the same deploy at the time you choose. It skips a commit
whose checks are unfinished or failed, and one that failed here or that you
undid. A failure shows a macOS notification and stays in `status`. Pick a time
after the 03:00 backup. A failed start is caught; a screen that is wrong is not.

## Staying online

- launchd starts the server when you log in, and again if it stops.
- The server keeps the Mac awake while it runs, on power. The screen may sleep.
- After a power cut the Mac must turn on and you must log in. To have it turn
  on by itself, run `sudo pmset -a autorestart 1`.
- After a Homebrew upgrade of Node, the server rebuilds its native modules on
  the next start.

Only this Mac can reach the server: `server.env` sets
`ACTUAL_HOSTNAME=127.0.0.1`.

## The Mac app

The app is a window onto the server: closing it stops nothing. It carries its
own copy of the screens, which is why a deploy rebuilds it. It is signed for
this Mac only, so build it here rather than copying it to another one. The first
one is installed by hand: build it as `buildMacApp` in `cli.mts` does, and copy
it to `/Applications`.

## Setting it up

`~/BigMoney` needs `server.env` (readable only by you, with the settings in
`.env.plaid.example`, `ACTUAL_PORT` and `ACTUAL_DATA_DIR` set to the full
path of `~/BigMoney/data`) and a built clone, which the install moves into place:

```bash
node bin/big-money-server/cli.mts install ~/BigMoney/app
```

Run `install` again, without a folder, to repair the service files. Keep the
clone outside `Documents`, `Desktop` and `Downloads`: macOS blocks
background services from those.

## If an update is cut off

A power cut or a killed process during step 3 or 4 heals itself at the next
start: unless the new version had already answered, the old version and the data
from before it go back. `status` warns until then; `restart` does it now.
