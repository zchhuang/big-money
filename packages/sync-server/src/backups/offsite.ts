import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';

import { PermanentJobError, RetryableJobError } from '#jobs/errors';
import type { JobDefinition, JobOwner, Jobs } from '#jobs/models';

import type { BackupTarget } from './local-target';
import { BACKUP_NAME_PATTERN, BackupError } from './models';
import { backupsToKeep } from './retention';
import type { RetentionPolicy } from './retention';
import { OffsiteError } from './s3-target';
import type { OffsiteTarget } from './s3-target';

// The off-site copy (W8.2 M3): a job of its own that mirrors BACKUP_DIR into
// the bucket, after the local backup is sealed and written. A slow or
// unreachable provider delays only this job: never the backup itself, the
// server's start, or the backup before an upgrade (uploaded by the first
// run after the server is up).

export const OFFSITE_JOB = 'backups.offsite';
/** One mirror per server; runs queued meanwhile coalesce. */
export const OFFSITE_JOB_KEY = 'backups:offsite';
export const OFFSITE_OWNER: JobOwner = { kind: 'system' };

export type OffsiteJobDeps = {
  local: BackupTarget;
  offsite: OffsiteTarget;
  retention?: RetentionPolicy;
  now?: () => Date;
  log?: (message: string) => void;
  /** After each attempt's result is recorded: alerts check it (W10). */
  afterOutcome?: () => void;
  /** Where each successful run leaves the backups it could not upload. */
  report?: OffsiteReport;
  /**
   * True while backups are off (BACKUP=off, or the owner's switch in the
   * app), read at each run: nothing is copied off-site then either.
   */
  isOff?: () => boolean;
};

/** A backup the bucket would not take, and why. */
export type OffsiteSkip = {
  name: string;
  /** `backup.offsite-too-large`, `backup.offsite-400`, … */
  code: string;
};

/**
 * The backups the last successful run could not upload, for `/health` and
 * the owner's alert. Held in memory, so null (unknown) from each start until
 * that start's run, which is queued at once, finds them again: never a 0
 * that only means the server restarted.
 */
export type OffsiteReport = { skipped: OffsiteSkip[] | null };

export function createOffsiteReport(): OffsiteReport {
  return { skipped: null };
}

export type OffsiteSync = {
  uploaded: string[];
  /** Backups already off-site whose missing `.sha256` was uploaded. */
  repaired: string[];
  /** Refused for this backup alone (too large, damaged, …); the rest went on. */
  skipped: OffsiteSkip[];
  removed: string[];
  /** Kept because the bucket refused the delete (no permission, object lock). */
  denied: string[];
  /** Kept locally but not on this disk (an iCloud placeholder). */
  unavailable: string[];
};

type EmptyPayload = Record<string, never>;

function parseEmpty(raw: unknown): EmptyPayload {
  if (
    typeof raw !== 'object' ||
    raw === null ||
    Array.isArray(raw) ||
    Object.keys(raw).length > 0
  ) {
    throw new Error('backups.offsite takes no payload');
  }
  return {};
}

async function hashFile(path: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

/**
 * The checksum the backup was written with, from its `.sha256` beside it.
 * The bucket checks the upload against it, so a backup damaged on this disk
 * since it was written is refused rather than copied.
 */
async function writtenSha256(path: string): Promise<string> {
  try {
    const sidecar = await readFile(`${path}.sha256`, 'utf8');
    const sha256 = /^([0-9a-f]{64})\s/.exec(sidecar)?.[1];
    if (sha256) return sha256;
  } catch {
    // No checksum file: hash the backup as it is.
  }
  return hashFile(path);
}

function isMissing(error: unknown) {
  return (
    error instanceof Error &&
    'code' in error &&
    (error.code === 'ENOENT' || error.code === 'EISDIR')
  );
}

/**
 * Whether a refusal concerns this one backup (too large, damaged since it
 * was written, a provider's own size limit), so the others still go up. A
 * refused key, throttling, a timeout or a server error concern the bucket:
 * the run fails and is retried.
 */
function isRefusedForThisBackup(error: unknown): error is OffsiteError {
  if (!(error instanceof OffsiteError)) return false;
  if (error.status === 'too-large') return true;
  return (
    typeof error.status === 'number' &&
    error.status >= 400 &&
    error.status < 500 &&
    ![401, 403, 408, 429].includes(error.status)
  );
}

/**
 * Uploads the local backups retention keeps that the bucket lacks, and the
 * `.sha256` of any backup there without one; then deletes from the bucket
 * what retention, applied to what the bucket holds, no longer keeps.
 *
 * A backup counts as off-site only with its `.sha256` beside it. One the
 * bucket refuses on its own account is skipped and reported; the others
 * still go up.
 */
export async function syncOffsite(
  local: BackupTarget,
  offsite: OffsiteTarget,
  {
    policy,
    now = new Date(),
    signal,
  }: { policy?: RetentionPolicy; now?: Date; signal?: AbortSignal } = {},
): Promise<OffsiteSync> {
  const request = signal ? { signal } : {};
  const retention = { ...(policy ? { policy } : {}), now };
  const localNames = await local.list();
  const { backups, checksums } = await offsite.inventory(request);
  const remoteNames = new Set(backups);
  // What to upload: what retention keeps over both sides, so nothing goes up
  // only to be pruned at once.
  const toUpload = backupsToKeep(
    [...new Set([...localNames, ...remoteNames])],
    retention,
  );
  const result: OffsiteSync = {
    uploaded: [],
    repaired: [],
    skipped: [],
    removed: [],
    denied: [],
    unavailable: [],
  };
  // Oldest first, so an interrupted run leaves the newest for the retry
  // only if the older ones are already there.
  let attempted = 0;
  let lastRefusal: OffsiteError | null = null;
  for (const name of localNames) {
    const complete = remoteNames.has(name) && checksums.has(name);
    if (complete || (!remoteNames.has(name) && !toUpload.has(name))) continue;
    signal?.throwIfAborted();
    const path = local.path(name);
    let sha256: string;
    try {
      sha256 = await writtenSha256(path);
    } catch (error) {
      if (!isMissing(error)) throw error;
      result.unavailable.push(name);
      continue;
    }
    attempted += 1;
    try {
      if (!remoteNames.has(name)) {
        // Refused before any request when over the single-upload limit.
        await offsite.putBackup(name, path, sha256, request);
        remoteNames.add(name);
        result.uploaded.push(name);
      } else {
        result.repaired.push(name);
      }
      await offsite.putChecksum(name, sha256, request);
    } catch (error) {
      if (!isRefusedForThisBackup(error)) throw error;
      lastRefusal = error;
      result.skipped.push({ name, code: `backup.offsite-${error.status}` });
    }
  }
  // Every upload tried was refused: likely the bucket, not the backups (a
  // bucket that wants a header we do not send). Fail the run, so it says so,
  // rather than succeed having copied nothing.
  if (lastRefusal && result.skipped.length === attempted) throw lastRefusal;
  // What to keep: retention applied to what the bucket holds. A backup only
  // this disk has (unavailable, skipped) cannot push out an older copy that
  // is off-site.
  const keep = backupsToKeep([...remoteNames], retention);
  for (const name of remoteNames) {
    if (keep.has(name)) continue;
    signal?.throwIfAborted();
    if ((await offsite.remove(name, request)) === 'removed') {
      result.removed.push(name);
    } else {
      result.denied.push(name);
    }
  }
  return result;
}

/** What an off-site failure tells the owner: a status, never a URL or key. */
function toJobError(error: unknown): Error {
  if (error instanceof OffsiteError) {
    if (error.status === 401 || error.status === 403) {
      return new PermanentJobError({
        code: 'backup.offsite-denied',
        action: 'configuration',
        message:
          'The off-site bucket refused the key. Check BACKUP_S3_ACCESS_KEY_ID, the secret and what the key may do.',
      });
    }
    return new RetryableJobError({
      // `backup.offsite-503`, `backup.offsite-timeout`, …
      code: `backup.offsite-${error.status}`,
      message: 'The off-site copy could not be uploaded.',
    });
  }
  return new RetryableJobError({
    code: 'backup.offsite-failed',
    message: 'The off-site copy could not be uploaded.',
  });
}

export function offsiteJob(deps: OffsiteJobDeps): JobDefinition<EmptyPayload> {
  const now = deps.now ?? (() => new Date());
  const log = deps.log ?? ((message: string) => console.log(message));
  return {
    type: OFFSITE_JOB,
    parsePayload: parseEmpty,
    // Each request has its own limit (an hour); the run, a few of them.
    timeoutMs: 3 * 60 * 60_000,
    // Bounded: 4 attempts over about two hours, then the alert says so; the
    // next backup tries again.
    maxAttempts: 4,
    backoff: { baseMs: 5 * 60_000, maxMs: 60 * 60_000 },
    ...(deps.afterOutcome ? { afterOutcome: deps.afterOutcome } : {}),
    async run({ owner, signal }) {
      if (owner.kind !== 'system') {
        throw new PermanentJobError({
          code: 'OWNER_INVALID',
          action: 'configuration',
        });
      }
      // Turning backups off does not cancel a run already queued.
      if (deps.isOff?.()) {
        log('Backups are off; nothing was copied off-site.');
        return;
      }
      let sync: OffsiteSync;
      try {
        sync = await syncOffsite(deps.local, deps.offsite, {
          ...(deps.retention ? { policy: deps.retention } : {}),
          now: now(),
          signal,
        });
      } catch (error) {
        const jobError = signal.aborted ? error : toJobError(error);
        const code =
          jobError instanceof PermanentJobError ||
          jobError instanceof RetryableJobError
            ? jobError.code
            : 'backup.offsite-failed';
        log(
          `Off-site copy failed (${code}). The local backups are fine. ${
            jobError instanceof PermanentJobError
              ? 'Fix the setting and restart the server.'
              : 'It will be tried again.'
          }`,
        );
        throw jobError;
      }
      if (deps.report) deps.report.skipped = sync.skipped;
      for (const name of sync.uploaded) log(`Off-site copy uploaded: ${name}`);
      for (const name of sync.repaired) {
        log(`Off-site checksum file uploaded: ${name}.sha256`);
      }
      for (const { name, code } of sync.skipped) {
        log(
          `Off-site: ${name} could not be uploaded (${code}); the others were. ${
            code === 'backup.offsite-too-large'
              ? 'It is larger than one upload may be (5 GiB).'
              : 'Check the backup with backup:restore --dry-run.'
          }`,
        );
      }
      if (sync.removed.length) {
        log(`Removed ${sync.removed.length} old off-site backups`);
      }
      if (sync.denied.length) {
        // A key without delete permission, or object lock: by design for
        // some owners, so not a failure. The bucket keeps them.
        log(
          `Off-site: the bucket refused to delete ${sync.denied.length} old backups (offsite.delete-denied); they stay there.`,
        );
      }
      if (sync.unavailable.length) {
        log(
          `Off-site: ${sync.unavailable.length} backups are not on this disk (an iCloud placeholder?), so they were not uploaded.`,
        );
      }
    },
  };
}

/** Queues a mirror run; joins one already queued or running. */
export function enqueueOffsite(jobs: Jobs) {
  jobs.enqueue(OFFSITE_JOB, {
    owner: OFFSITE_OWNER,
    payload: {},
    key: OFFSITE_JOB_KEY,
  });
}

/**
 * Downloads an off-site backup and its `.sha256` into `dir`, side by side as
 * restore expects them. `latest` is the newest backup in the bucket. Returns
 * the backup's path, and whether its `.sha256` was missing: restore then
 * goes on without it, as for a backup in BACKUP_DIR, and the caller warns.
 *
 * The `.sha256` only catches a damaged download: anyone who can write the
 * bucket can replace both files. What proves a backup is the restore itself:
 * age's authenticated decryption, the manifest's checksums and the backup
 * history, as for a backup from BACKUP_DIR.
 */
export async function downloadOffsiteBackup(
  offsite: OffsiteTarget,
  nameOrLatest: string,
  dir: string,
  { maxBytes }: { maxBytes?: number } = {},
): Promise<{ path: string; checksumMissing: boolean }> {
  let name = nameOrLatest;
  if (nameOrLatest === 'latest') {
    const names = await offsite.list();
    const newest = names.at(-1);
    if (!newest) throw new BackupError('offsite-missing');
    name = newest;
  }
  if (!BACKUP_NAME_PATTERN.test(name)) throw new BackupError('not-a-backup');
  const path = join(dir, name);
  let sidecar: string | null;
  try {
    sidecar = await offsite.download(
      name,
      path,
      maxBytes === undefined ? {} : { maxBytes },
    );
  } catch (error) {
    if (error instanceof OffsiteError && error.status === 404) {
      throw new BackupError('offsite-missing');
    }
    if (error instanceof OffsiteError && error.status === 'too-large') {
      throw new BackupError('offsite-too-large');
    }
    throw new BackupError('offsite-unavailable');
  }
  if (sidecar === null) return { path, checksumMissing: true };
  await writeFile(`${path}.sha256`, sidecar, { mode: 0o600 });
  return { path, checksumMissing: false };
}

/** The prefix of the folders a restore downloads into, beside `--to`. */
export const OFFSITE_STAGING_PREFIX = '.big-money-offsite-';

/**
 * A new private folder in `parent` to download an off-site backup into,
 * after removing any left there by a restore that was killed before it
 * could clean up (ciphertext only, but up to 5 GiB each).
 */
export async function makeOffsiteStaging(parent: string): Promise<string> {
  await mkdir(parent, { recursive: true });
  for (const entry of await readdir(parent)) {
    if (entry.startsWith(OFFSITE_STAGING_PREFIX)) {
      await rm(join(parent, entry), { recursive: true, force: true });
    }
  }
  return mkdtemp(join(parent, OFFSITE_STAGING_PREFIX));
}
