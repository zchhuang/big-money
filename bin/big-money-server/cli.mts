// Runs the owner's own Big Money server on a Mac: keeps it up, updates it, and
// goes back when an update fails. Guide: docs/big-money/SERVER.md.
import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  lstatSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { parseEnv } from 'node:util';

import { fetchChecksProblem, versionProblem } from './checks.mts';
import {
  createLaunchdService,
  hasAgent,
  installAgent,
  isHealthy,
  loadAgent,
  parseTime,
  removeAgent,
} from './launchd.mts';
import { createMacApp } from './mac-app.mts';
import { createReleases, paths } from './releases.mts';
import type { DeployResult, ServiceControl } from './releases.mts';
import { runYarn } from './yarn.mts';

const REPOSITORY = 'zchhuang/big-money';
const MAX_LOG_BYTES = 20_000_000;

const home = path.resolve(
  process.env.BIG_MONEY_HOME ?? path.join(homedir(), 'BigMoney'),
);
// A second home (a trial of this tool) must never touch the real one's agents.
const label = process.env.BIG_MONEY_LABEL ?? 'com.bigmoney.server';
const nightlyLabel = `${label}.nightly`;
const logFile = path.join(home, 'server.log');
const nightlyLog = path.join(home, 'nightly.log');
const lastUpdateFile = path.join(home, 'last-update.txt');
// Homebrew deletes its versioned folders on upgrade; its bin folder stays.
const nodeFolder = path.dirname(process.execPath);
const nodePath = [
  ...(nodeFolder.includes('/Cellar/') ? [] : [nodeFolder]),
  '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin',
].join(':');
const environment = {
  BIG_MONEY_HOME: home,
  BIG_MONEY_LABEL: label,
  PATH: nodePath,
};

/** Reads the port, and refuses settings that keep data where updates miss it. */
function readPort() {
  const env = parseEnv(readFileSync(path.join(home, 'server.env'), 'utf8'));
  const { data } = paths(home);
  const isOwnFolder = !existsSync(data) || lstatSync(data).isDirectory();
  if (env.ACTUAL_DATA_DIR !== data || !isOwnFolder) {
    throw new Error(`ACTUAL_DATA_DIR in server.env must be the folder ${data}`);
  }
  if (env.ACTUAL_SERVER_FILES || env.ACTUAL_USER_FILES) {
    throw new Error(
      'Remove ACTUAL_SERVER_FILES and ACTUAL_USER_FILES from server.env: an update could not protect data kept elsewhere.',
    );
  }
  return Number(env.ACTUAL_PORT ?? 5006);
}

const buildEnvironment = { ...process.env, PATH: nodePath };

function build(dir: string) {
  runYarn(dir, ['install', '--immutable'], buildEnvironment);
  runYarn(dir, ['build:server'], buildEnvironment);
  for (const file of [
    'packages/sync-server/build/app.js',
    'packages/desktop-client/build/index.html',
  ]) {
    if (!existsSync(path.join(dir, file))) {
      throw new Error(`The build did not make ${file}.`);
    }
  }
}

function buildMacApp(dir: string) {
  const env = {
    ...buildEnvironment,
    REACT_APP_BIG_MONEY_SERVER_URL: `http://localhost:${readPort()}`,
  };
  const flags = ['--skip-translations', '--skip-exe-build'];
  runYarn(dir, ['build:desktop', ...flags], env);
  const builder = ['workspace', 'desktop-electron', 'exec', 'electron-builder'];
  const target = ['--mac', 'dir', `--${process.arch}`, '--publish', 'never'];
  runYarn(dir, [...builder, ...target], env);
}

// Only the real server has an app; a trial home must name its own.
const macApp = createMacApp({
  home,
  app:
    process.env.BIG_MONEY_APP ??
    (label === 'com.bigmoney.server'
      ? '/Applications/Big Money.app'
      : path.join(home, 'Big Money.app')),
  build: buildMacApp,
});

/** The server has already moved, so a failure here is told, not undone. */
async function updateMacApp(releases: ReturnType<typeof createReleases>) {
  const release = releases.currentRelease();
  const commit = releases.currentCommit();
  if (!release || !commit) return;
  try {
    if ((await macApp.update(release, commit)) === 'updated') {
      console.log('The Mac app is updated too.');
    }
  } catch (error) {
    record(
      `The server runs ${commit.slice(0, 9)}, but the Mac app could not be updated: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  }
}

function rotateLog() {
  if (existsSync(logFile) && statSync(logFile).size > MAX_LOG_BYTES) {
    renameSync(logFile, `${logFile}.old`);
  }
}

function openReleases() {
  const launchd = createLaunchdService(label, readPort());
  const service = {
    ...launchd,
    async start() {
      rotateLog();
      await launchd.start();
    },
  };
  return { service, releases: createReleases({ home, service, build }) };
}

function record(message: string) {
  writeFileSync(
    lastUpdateFile,
    `${new Date().toLocaleString()}: ${message}\n`,
    { mode: 0o600 },
  );
  console.log(message);
}

function report(result: DeployResult) {
  if (result.outcome === 'rolled-back') {
    record(
      `${result.failed.slice(0, 9)} did not start, so ${result.commit.slice(0, 9)} is back in service with its data. The log is ${logFile}.`,
    );
    process.exitCode = 1;
  } else if (result.outcome === 'unchanged') {
    record(`Already on the latest version, ${result.commit.slice(0, 9)}.`);
  } else {
    record(`Now running ${result.commit.slice(0, 9)}.`);
  }
}

function notify(message: string) {
  spawnSync('osascript', [
    '-e',
    'on run argv\ndisplay notification (item 1 of argv) with title "Big Money"\nend run',
    message,
  ]);
}

async function install(checkout: string | undefined) {
  if (process.platform !== 'darwin') throw new Error('This needs a Mac.');
  const { releases, service } = openReleases();
  if (!releases.currentRelease()) {
    if (!checkout) throw new Error('Give the folder of a built checkout.');
    releases.adopt(path.resolve(checkout));
  }
  const command = path.join(home, 'big-money');
  const quote = (text: string) => `'${text.replaceAll("'", "'\\''")}'`;
  writeFileSync(
    command,
    `#!/bin/sh\nexport BIG_MONEY_HOME=${quote(home)} BIG_MONEY_LABEL=${quote(label)} PATH=${quote(nodePath)}\nexec node ${quote(`${home}/current/bin/big-money-server/cli.mts`)} "$@"\n`,
  );
  chmodSync(command, 0o700);
  await releases.exclusively(async () => {
    await installAgent({
      label,
      program: ['/bin/sh', `${home}/current/bin/big-money-server/run.sh`],
      environment,
      logFile,
      when: 'always',
    });
    await startServer(service);
  });
  console.log(`Running. Manage it with ${command}`);
}

async function startServer(service: ServiceControl) {
  await service.start();
  if (!(await service.waitUntilHealthy())) {
    throw new Error(`The server did not start. See ${logFile}.`);
  }
}

async function deploy(args: string[], isNightly: boolean) {
  const { releases } = openReleases();
  const ref = args.find(arg => !arg.startsWith('--')) ?? 'main';
  const commit = releases.resolveCommit(ref);
  if (isNightly && commit === releases.skippedCommit()) {
    record(
      `Did not update to ${commit.slice(0, 9)}: it failed or was undone before. Nightly updates go on with the next version.`,
    );
    return;
  }
  const running = releases.currentCommit();
  const refuse = (problem: string) => {
    const message = `Did not update to ${commit.slice(0, 9)}: ${problem}.`;
    if (!isNightly) throw new Error(message);
    record(message);
  };
  if (running && commit !== running && !args.includes('--same-version')) {
    const problem = versionProblem(
      releases.versionAt(running),
      releases.versionAt(commit),
    );
    if (problem) return refuse(problem);
  }
  if (commit !== running && !args.includes('--skip-checks')) {
    const problem = await fetchChecksProblem(REPOSITORY, commit);
    if (problem) return refuse(problem);
  }
  report(await releases.deploy(commit));
  await updateMacApp(releases);
}

async function undo(args: string[]) {
  const unknown = args.find(arg => /^-/.test(arg) && arg !== '--old-data');
  if (unknown) throw new Error(`"undo" does not know ${unknown}.`);
  const { releases } = openReleases();
  const version = args.find(arg => !arg.startsWith('-'));
  const withOldData = args.includes('--old-data');
  report(await releases.undo({ version, withOldData }));
  await updateMacApp(releases);
}

async function nightlyRun() {
  try {
    await deploy([], true);
    if (process.exitCode) {
      notify('Tonight\'s update had a problem. Run "big-money status".');
    }
  } catch (error) {
    record(`The nightly update failed: ${String(error)}`);
    notify('Tonight\'s update failed. Run "big-money status".');
    process.exitCode = 1;
  }
}

async function nightly(setting: string | undefined, time = '04:00') {
  if (setting === 'off') {
    await removeAgent(nightlyLabel);
    console.log('Nightly updates are off.');
  } else if (setting === 'on') {
    const when = parseTime(time);
    await installAgent({
      label: nightlyLabel,
      program: [path.join(home, 'big-money'), 'nightly-run'],
      environment,
      logFile: nightlyLog,
      when,
    });
    await loadAgent(nightlyLabel);
    console.log(`Nightly updates are on, at ${time}.`);
  } else {
    throw new Error('Use: nightly on [04:00], or nightly off.');
  }
}

/** Big Money's own version (1.x), as the running release's package says. */
function bigMoneyVersion(release: string | null) {
  try {
    const file = path.join(release ?? '', 'package.json');
    return String(JSON.parse(readFileSync(file, 'utf8')).version);
  } catch {
    return 'unknown';
  }
}

async function status() {
  const port = readPort();
  const { releases } = openReleases();
  const running = releases.currentCommit();
  console.log(
    (await isHealthy(label, port))
      ? `Server:   running at http://localhost:${port}`
      : `Server:   NOT answering. See ${logFile}`,
  );
  console.log(
    `Version:  ${bigMoneyVersion(releases.currentRelease())} (${running?.slice(0, 9)})`,
  );
  try {
    const latest = releases.resolveCommit('main');
    const latestVersion = releases.versionAt(latest);
    const problem =
      running && versionProblem(releases.versionAt(running), latestVersion);
    console.log(
      latest === running
        ? 'Latest:   you have it'
        : problem
          ? `Latest:   ${latest.slice(0, 9)} is still ${latestVersion}; cut a release to deploy it`
          : `Latest:   ${latestVersion} (${latest.slice(0, 9)}) is ready to deploy`,
    );
  } catch {
    console.log('Latest:   could not reach GitHub');
  }
  if (macApp.isInstalled()) {
    console.log(
      macApp.version() === running
        ? 'Mac app:  same version'
        : 'Mac app:  another version; "deploy" brings it along',
    );
  }
  console.log(`Nightly:  ${hasAgent(nightlyLabel) ? 'on' : 'off'}`);
  for (const copy of releases.keptCopies()) {
    console.log(
      `Copy:     data from ${copy.commit.slice(0, 9)}, as it was ${copy.at.toLocaleString()}`,
    );
  }
  if (existsSync(lastUpdateFile)) {
    console.log(`Last:     ${readFileSync(lastUpdateFile, 'utf8').trim()}`);
  }
  if (existsSync(paths(home).switching)) {
    console.log(
      'Warning:  an update is running, or was cut off. Run "restart" to finish one that was cut off.',
    );
  }
}

const USAGE = `Use: big-money <command>
  status               what is running, and whether there is something newer
  deploy [branch]      update now (from main unless you name a branch); it
                       must carry a newer version, or add --same-version
  undo                 go back to the version before, with today's data
  undo --old-data      go back to the data from before the update too
  undo <version> --old-data   further back; "status" lists the versions
  nightly on [04:00]   update every night; "nightly off" stops that
  restart | stop | start
  logs                 the last lines of the server's log`;

async function main([command, ...args]: string[]) {
  switch (command) {
    case 'install':
      return install(args[0]);
    case 'deploy':
      return deploy(args, false);
    case 'nightly-run':
      return nightlyRun();
    case 'nightly':
      return nightly(args[0], args[1]);
    case 'undo':
      return undo(args);
    case 'status':
      return status();
    case 'recover': {
      // run.sh, before each start.
      const outcome = openReleases().releases.recoverBeforeStart();
      if (outcome !== 'nothing') console.log(`Cut-off update: ${outcome}.`);
      return;
    }
    case 'stop': {
      const { releases, service } = openReleases();
      await releases.exclusively(service.stop);
      return console.log('Stopped until you start it or log in again.');
    }
    case 'start':
    case 'restart': {
      const { releases, service } = openReleases();
      await releases.exclusively(async () => {
        await service.stop();
        await startServer(service);
      });
      return console.log('Running.');
    }
    case 'logs':
      execFileSync('tail', ['-n', '60', logFile], { stdio: 'inherit' });
      return;
    default:
      console.log(USAGE);
      process.exitCode = command ? 1 : 0;
  }
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
