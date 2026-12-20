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
~/BigMoney/big-money undo --old-data
~/BigMoney/big-money nightly on 04:00
~/BigMoney/big-money nightly off
~/BigMoney/big-money restart
~/BigMoney/big-money logs
```

`stop` lasts until `start`, or until you log in again. [LOGS.md](LOGS.md) says
what each line of the log means.

## What a deploy does

1. Finds the newest `main` and refuses it unless the checks in `check.yml`
   (tests, types, lint and a server build) ran on that commit and nothing on it
   failed. The browser and screenshot tests run on the pull request only.
   `deploy <branch>` takes another branch; `--skip-checks` skips the question.
   It also refuses a version that lacks a migration the running one has, and
   one whose version is not newer than the running one: every deploy is a
   release, cut with `yarn version:bump` ([RELEASES.md](RELEASES.md)).
   `--same-version` overrides that, for an emergency only.
2. Copies the running version, checks out the new one in the copy, and builds
   it. The server keeps running, and a failed build changes nothing.
3. Stops the server, copies the data, and starts the new version. This is the
   only time it is offline: seconds, or longer when the server makes a backup
   before a migration ([BACKUP.md](BACKUP.md)).
4. Once the new version answers, keeps that copy for `undo`
   ([Going back](#going-back)). If it does not answer, puts the old version **and the data
   from before** back. What the failed version wrote is kept in
   `~/BigMoney/data.failed-update` until the next failure.
5. Rebuilds the Mac app from the same version and replaces
   `/Applications/Big Money.app`, if it is there. This takes about 90 seconds.
   If the app is open, it quits and opens again. If this step fails, the server
   stays on the new version, the old app stays, and `status` says so; `deploy`
   tries again.

**Nightly** runs the same deploy at the time you choose. It skips a commit
whose checks are unfinished or failed, and one that failed here or that you
undid. A failure shows a macOS notification and stays in `status`. Pick a time
after the 03:00 backup. A failed start is caught; a screen that is wrong is not.

## Going back

Each update leaves a copy of the data from just before it in
`~/BigMoney/data.kept`, for a week. `status` lists the copies. They share disk
space with the live data, so they cost only what has changed since. They are on
the same disk: they are no backup.

- **`undo`** goes back to the version before and keeps today's data. It refuses
  when an update since changed how data is stored, because the old version
  cannot read that.
- **`undo --old-data`** also puts the data back as it was just before the
  update, so it works after any update. Today's data becomes a copy in its turn:
  `undo --old-data` again returns to the newer version with that data.
- **`undo <version> --old-data`** goes further back, to any version in
  `status`. It builds that version first, which takes about a minute.

If the version it goes back to does not answer, the newer one and today's data
return, as in a deploy.

**What `--old-data` does to things entered since the update:**

| Entered since                                                                           | After going back                                                                               |
| --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Budget changes: transactions, categories, amounts, rules, schedules                     | Come back when a device that has them next syncs. Open the app on each device you used.        |
| Bank connections, sign-ins, alerts, AI answers, and review decisions kept on the server | Gone from the server, and only in the copy. Connect the bank, sign in, or decide again.        |
| Bank transactions fetched since                                                         | Already in the budget as above; the next bank sync fetches them again without adding a second. |

There is one exception. If the update also changed the budget file itself (a new
file in `packages/loot-core/migrations`), a device that opened the budget since
cannot open its own copy in the old version, so its changes do not come back.
Remove the budget from that device and download it again.

### The first update that has this

An update runs with the tool of the version it replaces, and a tool from before
2026-12-16 keeps no copy. To have one from that update too, run it with the new
tool:

```bash
git clone --depth 1 https://github.com/zchhuang/big-money ~/big-money-tool
```

```bash
node ~/big-money-tool/bin/big-money-server/cli.mts deploy
```

Back on a version from before then, `~/BigMoney/big-money` is the old tool
again: it ignores `--old-data`, and its updates keep no copy. Run the same file with `undo --old-data` or `deploy` instead.

## Staying online

- launchd starts the server when you log in, and again if it stops.
- The server keeps the Mac awake while it runs, on power. The screen may sleep.
- After a power cut the Mac must turn on and you must log in. To have it turn
  on by itself, run `sudo pmset -a autorestart 1`.
- After a Homebrew upgrade of Node, the server rebuilds its native modules on
  the next start.

The server answers only this Mac: `server.env` sets
`ACTUAL_HOSTNAME=127.0.0.1`. Other devices come in through Tailscale, below.

## From your phone

Tailscale gives the server an https address that only devices signed in to your
own Tailscale account can open. It is not on the public internet. Set it up
once, with Tailscale running on the Mac and HTTPS certificates turned on in its
admin console:

```bash
/Applications/Tailscale.app/Contents/MacOS/Tailscale serve --bg 5006
```

`Tailscale serve status` shows the address. On the phone, install Tailscale,
sign in to the same account, open the address in Safari and choose Share, Add to
Home Screen. The Mac has to be on and awake.
`Tailscale serve --https=443 off` closes the address again.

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
