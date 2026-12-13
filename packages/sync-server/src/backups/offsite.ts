import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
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
};

export type OffsiteSync = {
  uploaded: string[];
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
 * Uploads the local backups retention keeps that the bucket lacks, then
 * deletes from the bucket what retention no longer keeps. Retention counts
 * both sides, so a backup only the bucket still has is judged like any other.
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
  const localNames = await local.list();
  const remoteNames = new Set(await offsite.list());
  const keep = backupsToKeep([...new Set([...localNames, ...remoteNames])], {
    ...(policy ? { policy } : {}),
    now,
  });
  const result: OffsiteSync = {
    uploaded: [],
    removed: [],
    denied: [],
    unavailable: [],
  };
  // Oldest first, so an interrupted run leaves the newest for the retry
  // only if the older ones are already there.
  for (const name of localNames) {
    if (!keep.has(name) || remoteNames.has(name)) continue;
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
    await offsite.putFile(name, path, sha256);
    result.uploaded.push(name);
  }
  for (const name of remoteNames) {
    if (keep.has(name)) continue;
    signal?.throwIfAborted();
    if ((await offsite.remove(name)) === 'removed') result.removed.push(name);
    else result.denied.push(name);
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
      for (const name of sync.uploaded) log(`Off-site copy uploaded: ${name}`);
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
 * restore expects them, and returns the backup's path. `latest` is the newest
 * backup in the bucket.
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
): Promise<string> {
  let name = nameOrLatest;
  if (nameOrLatest === 'latest') {
    const names = await offsite.list();
    const newest = names.at(-1);
    if (!newest) throw new BackupError('offsite-missing');
    name = newest;
  }
  if (!BACKUP_NAME_PATTERN.test(name)) throw new BackupError('not-a-backup');
  const path = join(dir, name);
  let sidecar: string;
  try {
    sidecar = await offsite.download(name, path);
  } catch (error) {
    if (error instanceof OffsiteError && error.status === 404) {
      throw new BackupError('offsite-missing');
    }
    throw new BackupError('offsite-unavailable');
  }
  await writeFile(`${path}.sha256`, sidecar, { mode: 0o600 });
  return path;
}
