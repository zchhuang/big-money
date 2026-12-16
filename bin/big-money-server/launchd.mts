import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import type { ServiceControl } from './releases.mts';

// Past a backup before migrations, which the server makes before it listens.
const START_TIMEOUT_MS = 10 * 60_000;
const STOP_TIMEOUT_MS = 90_000;
const MAX_STARTS = 3;

export type AgentOptions = {
  label: string;
  program: string[];
  environment: Record<string, string>;
  logFile: string;
  /** Kept running, or run once a day at a local time. */
  when: 'always' | { hour: number; minute: number };
};

function escapeXml(text: string) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

export function agentPlist({
  label,
  program,
  environment,
  logFile,
  when,
}: AgentOptions) {
  const string = (text: string) => `<string>${escapeXml(text)}</string>`;
  const schedule =
    when === 'always'
      ? '<key>RunAtLoad</key><true/>\n  <key>KeepAlive</key><true/>\n  <key>ExitTimeOut</key><integer>60</integer>'
      : `<key>StartCalendarInterval</key><dict><key>Hour</key><integer>${when.hour}</integer><key>Minute</key><integer>${when.minute}</integer></dict>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>${string(label)}
  <key>ProgramArguments</key><array>${program.map(string).join('')}</array>
  <key>EnvironmentVariables</key><dict>${Object.entries(environment)
    .map(([key, value]) => `<key>${escapeXml(key)}</key>${string(value)}`)
    .join('')}</dict>
  <key>StandardOutPath</key>${string(logFile)}
  <key>StandardErrorPath</key>${string(logFile)}
  <key>Umask</key><integer>63</integer>
  ${schedule}
</dict>
</plist>
`;
}

/** Reads a time like 04:00. */
export function parseTime(text: string) {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(text);
  if (!match) throw new Error(`"${text}" is not a time like 04:00.`);
  return { hour: Number(match[1]), minute: Number(match[2]) };
}

const domain = () => `gui/${process.getuid?.() ?? 0}`;

export function agentFile(label: string) {
  return path.join(homedir(), 'Library', 'LaunchAgents', `${label}.plist`);
}

function describeAgent(label: string) {
  const result = spawnSync('launchctl', ['print', `${domain()}/${label}`], {
    encoding: 'utf8',
  });
  return result.status === 0 ? result.stdout : null;
}

function isLoaded(label: string) {
  return describeAgent(label) !== null;
}

function agentPid(label: string) {
  const pid = /^\s*pid = (\d+)/m.exec(describeAgent(label) ?? '')?.[1];
  return pid ? Number(pid) : null;
}

function isAlive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export async function unloadAgent(label: string) {
  if (!isLoaded(label)) return;
  const pid = agentPid(label);
  spawnSync('launchctl', ['bootout', `${domain()}/${label}`]);
  const deadline = Date.now() + STOP_TIMEOUT_MS;
  while (isLoaded(label) || (pid !== null && isAlive(pid))) {
    if (Date.now() > deadline) throw new Error(`${label} did not stop.`);
    await sleep(250);
  }
}

export async function loadAgent(label: string) {
  if (isLoaded(label)) return;
  execFileSync('launchctl', ['bootstrap', domain(), agentFile(label)]);
}

export async function installAgent(options: AgentOptions) {
  await unloadAgent(options.label);
  mkdirSync(path.dirname(agentFile(options.label)), { recursive: true });
  writeFileSync(agentFile(options.label), agentPlist(options), { mode: 0o600 });
}

export async function removeAgent(label: string) {
  await unloadAgent(label);
  rmSync(agentFile(label), { force: true });
}

export function hasAgent(label: string) {
  return existsSync(agentFile(label));
}

/** Whether our own server answers, not another one on the same port. */
export async function isHealthy(label: string, port: number) {
  const pid = agentPid(label);
  if (pid === null) return false;
  const listeners = spawnSync(
    'lsof',
    ['-nP', '-a', '-p', String(pid), `-iTCP:${port}`, '-sTCP:LISTEN', '-t'],
    { encoding: 'utf8' },
  );
  if (listeners.stdout.trim() !== String(pid)) return false;
  try {
    const signal = AbortSignal.timeout(5000);
    const base = `http://127.0.0.1:${port}`;
    const health = await fetch(`${base}/health`, { signal });
    const page = await fetch(`${base}/`, { signal });
    const body: { status?: string } = await health.json();
    return page.ok && body.status === 'UP';
  } catch {
    return false;
  }
}

export function createLaunchdService(
  label: string,
  port: number,
): ServiceControl {
  return {
    stop: () => unloadAgent(label),
    start: () => loadAgent(label),
    async waitUntilHealthy() {
      const deadline = Date.now() + START_TIMEOUT_MS;
      while (Date.now() < deadline) {
        if (await isHealthy(label, port)) return true;
        const starts = /\bruns = (\d+)/.exec(describeAgent(label) ?? '')?.[1];
        if (Number(starts ?? 0) >= MAX_STARTS) return false;
        await sleep(500);
      }
      return false;
    },
  };
}
