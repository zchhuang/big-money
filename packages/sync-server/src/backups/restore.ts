import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

import Database from 'better-sqlite3';

import { financialContext } from '#financial/repository';
import { createVault } from '#plaid/vault';
import { keyOpensSealedData } from '#profiles/secrets';

import {
  decryptArchive,
  extractArchive,
  isArchivePath,
  listArchive,
} from './archive';
import type { ArchiveEntry } from './archive';
import { readBackupHistory } from './history';
import { isMissing } from './local-target';
import {
  ARCHIVE_ACCOUNT_DB,
  BACKUP_FORMAT,
  BACKUP_FORMAT_VERSION,
  BACKUP_HISTORY,
  BackupError,
  MANIFEST_NAME,
} from './models';
import type {
  BackupCounts,
  BackupManifest,
  RestoreReport,
  VaultCheck,
} from './models';
import { SERVER_LOCK_FILE, tryAcquireServerLock } from './server-lock';
import { DEFAULT_BACKUP_FOLDER } from './settings';
import { describeFile } from './snapshot';
import {
  removeStaleStaging,
  RESTORE_STAGING_PREFIX as STAGING_PREFIX,
} from './staging';

const ASIDE_PREFIX = '.before-restore-';
const MAX_MANIFEST_BYTES = 1024 * 1024;

/** The file operations a restore makes; tests replace them to inject failures. */
export type RestoreFileOps = {
  rename(from: string, to: string): Promise<void>;
  rm(path: string): Promise<void>;
  chmod(path: string, mode: number): Promise<void>;
  copyFile(from: string, to: string): Promise<void>;
};

const FILE_OPS: RestoreFileOps = {
  rename: (from, to) => fs.rename(from, to),
  rm: path => fs.rm(path),
  chmod: (path, mode) => fs.chmod(path, mode),
  copyFile: (from, to) => fs.copyFile(from, to),
};

export type UnknownBackup = {
  createdAt: string;
  host: string;
  appVersion: string;
};

export type RestoreOptions = {
  /** The `.tar.gz.age` file. A `.sha256` beside it is checked first. */
  archive: string;
  /** The owner's age private keys. Never stored by the server. */
  identities: string[];
  /** The data directory to restore into. Not needed for a dry run. */
  target?: string;
  /** The vault key (PLAID_ENCRYPTION_KEY) the backed-up server used. */
  vaultKey: Buffer | null;
  /** Restore sealed data even though no vault key is given. */
  withoutVaultKey?: boolean;
  /** Move a non-empty target aside instead of refusing. */
  replace?: boolean;
  /**
   * Folders that stay where they are when they sit in the target (BACKUP_DIR,
   * the backup's own folder), as the default `backups` folder does. One
   * deeper inside the target than its top level is refused.
   */
  keep?: string[];
  dryRun?: boolean;
  /** Every migration this server version has. */
  knownMigrations: string[];
  /**
   * Backup history files to check the archive against, besides the target's
   * own. None existing means the history is unavailable.
   */
  historyPaths?: string[];
  /**
   * Asked before restoring a backup no history records. Without it, such a
   * backup is refused (a dry run only reports it).
   */
  confirmUnknown?: (backup: UnknownBackup) => Promise<boolean>;
  now?: Date;
  fileOps?: Partial<RestoreFileOps>;
};

/**
 * Restores a backup into an empty data directory, after checking every entry,
 * file, the schema version, the vault key and where the backup came from.
 * Everything that can fail is done on a staged copy first; only then is the
 * target swapped, and a failed swap is put back. Pending migrations run when
 * the server next starts, as after any upgrade.
 */
export async function restoreBackup(
  options: RestoreOptions,
): Promise<RestoreReport> {
  const { dryRun = false } = options;
  const target = options.target ? resolve(options.target) : null;
  if (dryRun || !target) {
    if (!dryRun) throw new Error('restore needs a target folder');
    // A dry run never touches a target: it stages in the system's temp folder.
    await fs.mkdir(tmpdir(), { recursive: true });
    return withStaging(tmpdir(), options, staging =>
      checkBackup(options, staging, null),
    );
  }

  // The target is owned for the whole restore, as a running server owns it:
  // a server cannot start in it meanwhile, and a running one refuses us.
  let created = false;
  try {
    await fs.mkdir(target, { mode: 0o700 });
    created = true;
  } catch (error) {
    if (
      !(error instanceof Error && 'code' in error && error.code === 'EEXIST')
    ) {
      throw error;
    }
  }
  const lock = tryAcquireServerLock(target);
  if (!lock) {
    throw new BackupError('server-running', join(target, SERVER_LOCK_FILE));
  }
  let restored = false;
  try {
    // The backup being restored stays too: its folder, or the file itself
    // when it lies at the top of the target.
    const archive = resolve(options.archive);
    const oldEntries = await dataEntries(target, [
      ...(options.keep ?? []),
      dirname(archive) === resolve(target) ? archive : dirname(archive),
    ]);
    if (oldEntries.length > 0 && !options.replace) {
      throw new BackupError('target-not-empty');
    }
    // Staged inside the target, so every move is a rename on one file
    // system, even when the target is a mount point (Docker's /data).
    const report = await withStaging(target, options, async staging => {
      const checked = await checkBackup(options, staging, target);
      return replaceContents(options, staging, target, oldEntries, checked);
    });
    restored = true;
    return report;
  } finally {
    lock.release();
    if (created && !restored) {
      await fs.rm(target, { recursive: true, force: true });
    }
  }
}

async function withStaging<T>(
  parent: string,
  options: RestoreOptions,
  run: (staging: string) => Promise<T>,
): Promise<T> {
  const now = options.now ?? new Date();
  await removeStaleStaging(parent, STAGING_PREFIX, now.getTime());
  // Private to the owner: mkdtemp makes it 0700.
  const staging = await fs.mkdtemp(join(parent, STAGING_PREFIX));
  try {
    return await run(staging);
  } finally {
    await fs.rm(staging, { recursive: true, force: true });
  }
}

// Decrypts, extracts and checks the backup into `<staging>/content`. Writes
// nothing outside the staging folder.
async function checkBackup(
  options: RestoreOptions,
  staging: string,
  target: string | null,
): Promise<RestoreReport> {
  const archiveHash = await sha256Of(options.archive);
  await checkSidecar(options.archive, archiveHash);
  const contentDir = join(staging, 'content');
  await fs.mkdir(contentDir, { mode: 0o700 });
  const tarFile = join(staging, 'archive.tar.gz');
  await decryptArchive(options.archive, options.identities, tarFile);
  const entries = await listArchive(tarFile);
  const manifestEntry = entries.find(entry => entry.path === MANIFEST_NAME);
  if (!manifestEntry || manifestEntry.size > MAX_MANIFEST_BYTES) {
    throw new BackupError('not-a-backup');
  }
  await extractArchive(tarFile, contentDir, [MANIFEST_NAME]);
  const manifest = await readManifest(contentDir);
  // The headers must declare exactly the manifest's files and sizes, so
  // extraction writes no more than the manifest says.
  checkEntries(entries, manifest);
  await extractArchive(
    tarFile,
    contentDir,
    manifest.files.map(file => file.path),
  );
  await checkFiles(contentDir, manifest);

  const known = new Set(options.knownMigrations);
  if (manifest.migrations.some(title => !known.has(title))) {
    throw new BackupError('unknown-migration');
  }
  const applied = new Set(manifest.migrations);
  const pendingMigrations = options.knownMigrations.filter(
    title => !applied.has(title),
  );

  for (const file of manifest.files) {
    if (file.path.endsWith('.sqlite')) {
      checkIntegrity(join(contentDir, file.path));
    }
  }
  const accountDb = new Database(join(contentDir, ARCHIVE_ACCOUNT_DB), {
    readonly: true,
    fileMustExist: true,
  });
  let vault: VaultCheck;
  let counts: BackupCounts;
  try {
    vault = checkVault(accountDb, options.vaultKey, !!options.withoutVaultKey);
    counts = countRecords(accountDb);
  } finally {
    accountDb.close();
  }

  const history = await readBackupHistory([
    ...(target ? [join(target, BACKUP_HISTORY)] : []),
    ...(options.historyPaths ?? []),
  ]);
  return {
    dryRun: options.dryRun ?? false,
    manifest,
    counts,
    pendingMigrations,
    vault,
    movedAside: null,
    provenance: history?.has(archiveHash) ? 'recorded' : 'unknown',
  };
}

// After the owner confirms an unrecorded backup, prepares the staged copy and
// swaps it in for the target's contents.
async function replaceContents(
  options: RestoreOptions,
  staging: string,
  target: string,
  oldEntries: string[],
  report: RestoreReport,
): Promise<RestoreReport> {
  const ops: RestoreFileOps = { ...FILE_OPS, ...options.fileOps };
  const contentDir = join(staging, 'content');
  if (report.provenance === 'unknown') {
    const { manifest } = report;
    const backup = {
      createdAt: manifest.createdAt,
      host: manifest.host,
      appVersion: manifest.appVersion,
    };
    if (!options.confirmUnknown) {
      throw new BackupError(
        'unknown-backup',
        `It says it was made ${backup.createdAt} on "${backup.host}".`,
      );
    }
    if (!(await options.confirmUnknown(backup))) {
      throw new BackupError('restore-declined');
    }
  }

  // Every fallible step on the staged copy, before the target is touched.
  try {
    // The manifest has been checked; the server does not read it.
    await ops.rm(join(contentDir, MANIFEST_NAME));
    if (oldEntries.includes(BACKUP_HISTORY)) {
      await ops.copyFile(
        join(target, BACKUP_HISTORY),
        join(contentDir, BACKUP_HISTORY),
      );
    }
    await makePrivate(ops, contentDir);
  } catch {
    throw new BackupError('restore-failed');
  }
  const movedAside = await swapContents(
    ops,
    contentDir,
    target,
    oldEntries,
    options.now ?? new Date(),
  );
  return { ...report, movedAside };
}

// Moves the target's data into `<target>/.before-restore-<time>/`, then the
// staged files into the target. The target folder itself is never renamed,
// so a mount point works. On failure every move is undone; if undoing fails
// too, the error says where the old data is.
async function swapContents(
  ops: RestoreFileOps,
  contentDir: string,
  target: string,
  oldEntries: string[],
  now: Date,
): Promise<string | null> {
  // Never deleted, and never pruned: the owner removes it when sure.
  const aside =
    oldEntries.length > 0
      ? join(
          target,
          `${ASIDE_PREFIX}${now.toISOString().replace(/[-:.]/g, '')}`,
        )
      : null;
  const movedOld: string[] = [];
  const placed: string[] = [];
  try {
    if (aside) {
      await fs.mkdir(aside, { mode: 0o700 });
      for (const name of oldEntries) {
        await ops.rename(join(target, name), join(aside, name));
        movedOld.push(name);
      }
    }
    for (const name of await fs.readdir(contentDir)) {
      await ops.rename(join(contentDir, name), join(target, name));
      placed.push(name);
    }
  } catch {
    try {
      for (const name of placed.reverse()) {
        await ops.rename(join(target, name), join(contentDir, name));
      }
      for (const name of movedOld.reverse()) {
        await ops.rename(join(aside ?? target, name), join(target, name));
      }
    } catch {
      throw new BackupError(
        'restore-rollback-failed',
        aside
          ? `Your old data is in ${aside}; move its contents back into ${target}.`
          : `Remove the partly restored files from ${target}.`,
      );
    }
    if (aside) await fs.rmdir(aside).catch(() => undefined);
    throw new BackupError('restore-failed');
  }
  return aside;
}

// The top-level names in `dir` of the folders to keep there. A folder
// deeper inside would move aside with its parent: refused, before anything
// is changed.
function keptNames(dir: string, keep: string[]): Set<string> {
  const names = new Set<string>([DEFAULT_BACKUP_FOLDER]);
  for (const path of keep) {
    const inside = relative(resolve(dir), resolve(path));
    if (inside === '' || inside.startsWith('..') || isAbsolute(inside)) {
      continue;
    }
    const parts = inside.split(sep);
    if (parts.length > 1) throw new BackupError('backups-inside-data');
    names.add(parts[0]);
  }
  return names;
}

// What in a data folder is data: everything but the lock, restore staging,
// earlier move-asides and the backup folders (the default one, BACKUP_DIR):
// they stay where they are, hold the backups, perhaps the one being
// restored, and are never data.
async function dataEntries(dir: string, keep: string[]): Promise<string[]> {
  const kept = keptNames(dir, keep);
  return (await fs.readdir(dir)).filter(
    name =>
      !name.startsWith(SERVER_LOCK_FILE) &&
      !name.startsWith(STAGING_PREFIX) &&
      !name.startsWith(ASIDE_PREFIX) &&
      !kept.has(name),
  );
}

async function sha256Of(path: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) {
    const bytes: Buffer = chunk;
    hash.update(bytes);
  }
  return hash.digest('hex');
}

async function checkSidecar(archive: string, hash: string) {
  let sidecar: string;
  try {
    sidecar = await fs.readFile(`${archive}.sha256`, 'utf8');
  } catch (error) {
    if (isMissing(error)) return;
    throw error;
  }
  if (sidecar.trim().split(/\s+/)[0] !== hash) {
    throw new BackupError('checksum-mismatch');
  }
}

async function readManifest(contentDir: string): Promise<BackupManifest> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(
      await fs.readFile(join(contentDir, MANIFEST_NAME), 'utf8'),
    );
  } catch {
    throw new BackupError('not-a-backup');
  }
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    !('format' in parsed) ||
    parsed.format !== BACKUP_FORMAT ||
    !('version' in parsed) ||
    typeof parsed.version !== 'number'
  ) {
    throw new BackupError('not-a-backup');
  }
  if (parsed.version > BACKUP_FORMAT_VERSION) {
    throw new BackupError('unsupported-format');
  }
  if (
    !('migrations' in parsed) ||
    !Array.isArray(parsed.migrations) ||
    !parsed.migrations.every(title => typeof title === 'string') ||
    !('files' in parsed) ||
    !Array.isArray(parsed.files) ||
    !('createdAt' in parsed) ||
    typeof parsed.createdAt !== 'string' ||
    !('appVersion' in parsed) ||
    typeof parsed.appVersion !== 'string'
  ) {
    throw new BackupError('not-a-backup');
  }
  const files = parsed.files.map((file: unknown) => {
    if (
      typeof file !== 'object' ||
      file === null ||
      !('path' in file) ||
      typeof file.path !== 'string' ||
      !isArchivePath(file.path) ||
      file.path === MANIFEST_NAME ||
      !('size' in file) ||
      typeof file.size !== 'number' ||
      !('sha256' in file) ||
      typeof file.sha256 !== 'string'
    ) {
      throw new BackupError('not-a-backup');
    }
    return { path: file.path, size: file.size, sha256: file.sha256 };
  });
  if (!files.some(file => file.path === ARCHIVE_ACCOUNT_DB)) {
    throw new BackupError('not-a-backup');
  }
  return {
    format: BACKUP_FORMAT,
    version: parsed.version,
    createdAt: parsed.createdAt,
    appVersion: parsed.appVersion,
    host:
      'host' in parsed && typeof parsed.host === 'string'
        ? parsed.host
        : 'unknown',
    migrations: parsed.migrations,
    files,
  };
}

// The archive's entries are exactly the manifest's files, at their sizes.
function checkEntries(entries: ArchiveEntry[], manifest: BackupManifest) {
  const files = new Map(manifest.files.map(file => [file.path, file.size]));
  const others = entries.filter(entry => entry.path !== MANIFEST_NAME);
  if (
    others.length !== files.size ||
    others.some(entry => !files.has(entry.path))
  ) {
    throw new BackupError('checksum-mismatch');
  }
  if (others.some(entry => files.get(entry.path) !== entry.size)) {
    throw new BackupError('size-mismatch');
  }
}

async function listFiles(root: string, dir = root): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await listFiles(root, path)));
    else files.push(relative(root, path).split('\\').join('/'));
  }
  return files;
}

// Exactly the files the manifest lists, each with its size and checksum.
async function checkFiles(contentDir: string, manifest: BackupManifest) {
  const listed = new Set(manifest.files.map(file => file.path));
  const present = (await listFiles(contentDir)).filter(
    path => path !== MANIFEST_NAME,
  );
  if (
    present.length !== listed.size ||
    present.some(path => !listed.has(path))
  ) {
    throw new BackupError('checksum-mismatch');
  }
  for (const file of manifest.files) {
    const actual = await describeFile(contentDir, file.path);
    if (actual.size !== file.size || actual.sha256 !== file.sha256) {
      throw new BackupError('checksum-mismatch');
    }
  }
}

function checkIntegrity(path: string) {
  let ok = false;
  try {
    const db = new Database(path, { readonly: true, fileMustExist: true });
    try {
      ok = db.pragma('integrity_check', { simple: true }) === 'ok';
    } finally {
      db.close();
    }
  } catch {
    ok = false;
  }
  if (!ok) throw new BackupError('damaged-archive');
}

function hasTable(db: Database.Database, table: string): boolean {
  return !!db
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(table);
}

function hasColumn(db: Database.Database, table: string, column: string) {
  return !!db
    .prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?')
    .get(table, column);
}

function hasRows(db: Database.Database, table: string): boolean {
  return (
    hasTable(db, table) && !!db.prepare(`SELECT 1 FROM ${table} LIMIT 1`).get()
  );
}

// Whether the vault key opens what the backup sealed: the checks the server
// runs at startup, plus the oldest financial account.
function checkVault(
  db: Database.Database,
  key: Buffer | null,
  withoutVaultKey: boolean,
): VaultCheck {
  const sealed = ['profile_secrets', 'plaid_items', 'financial_accounts'].some(
    table => hasRows(db, table),
  );
  if (!sealed) return 'nothing-sealed';
  if (!key) {
    if (withoutVaultKey) return 'skipped';
    throw new BackupError('vault-key-missing');
  }
  if (!keyOpensSealedData(db, key) || !opensFinancialAccount(db, key)) {
    throw new BackupError('vault-key-wrong');
  }
  return 'opened';
}

function opensFinancialAccount(db: Database.Database, key: Buffer): boolean {
  if (
    !hasTable(db, 'financial_accounts') ||
    !hasColumn(db, 'financial_accounts', 'profile_id')
  ) {
    return true;
  }
  const account = db
    .prepare<[], { profile_id: string; id: string; payload: string }>(
      'SELECT profile_id, id, payload FROM financial_accounts ORDER BY rowid LIMIT 1',
    )
    .get();
  if (!account) return true;
  try {
    createVault(key).open(
      account.payload,
      financialContext(account.profile_id, 'account', account.id),
    );
    return true;
  } catch {
    return false;
  }
}

function count(db: Database.Database, table: string, where = ''): number {
  if (!hasTable(db, table)) return 0;
  const row = db
    .prepare<[], { n: number }>(`SELECT COUNT(*) AS n FROM ${table} ${where}`)
    .get();
  return row?.n ?? 0;
}

function countRecords(db: Database.Database): BackupCounts {
  return {
    accounts: count(db, 'user_credentials'),
    budgets: count(db, 'files', 'WHERE deleted = 0'),
    profiles: count(db, 'profiles'),
    bankConnections: count(db, 'plaid_items'),
    financialAccounts: count(db, 'financial_accounts'),
    financialTransactions: count(db, 'financial_transactions'),
  };
}

// Restored data is the owner's alone: folders 0700, files 0600.
async function makePrivate(ops: RestoreFileOps, dir: string) {
  await ops.chmod(dir, 0o700);
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) await makePrivate(ops, path);
    else await ops.chmod(path, 0o600);
  }
}
