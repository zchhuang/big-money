import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  rmdir,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';

import Database from 'better-sqlite3';

import { financialContext } from '#financial/repository';
import { createVault } from '#plaid/vault';
import { keyOpensSealedData } from '#profiles/secrets';

import { isArchivePath, unpackArchive } from './archive';
import { isMissing } from './local-target';
import {
  ARCHIVE_ACCOUNT_DB,
  BACKUP_FORMAT,
  BACKUP_FORMAT_VERSION,
  BackupError,
  MANIFEST_NAME,
} from './models';
import type {
  BackupCounts,
  BackupManifest,
  RestoreReport,
  VaultCheck,
} from './models';
import { describeFile } from './snapshot';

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
  dryRun?: boolean;
  /** Every migration this server version has. */
  knownMigrations: string[];
  now?: Date;
};

/**
 * Restores a backup into an empty data directory, after checking every file,
 * the schema version and the vault key. Pending migrations run when the server
 * next starts, as after any upgrade.
 */
export async function restoreBackup(
  options: RestoreOptions,
): Promise<RestoreReport> {
  const { archive, dryRun = false, now = new Date() } = options;
  const target = options.target ? resolve(options.target) : null;
  if (!dryRun && !target) throw new Error('restore needs a target folder');
  const targetHasData = target ? await hasEntries(target) : false;
  if (!dryRun && targetHasData && !options.replace) {
    throw new BackupError('target-not-empty');
  }
  await checkSidecar(archive);

  // Plaintext is staged beside the target, so it can be renamed into place,
  // and private to the owner (mkdtemp makes it 0700).
  const stagingParent = target && !dryRun ? dirname(target) : tmpdir();
  await mkdir(stagingParent, { recursive: true });
  const staging = await mkdtemp(join(stagingParent, '.big-money-restore-'));
  try {
    const contentDir = join(staging, 'content');
    await mkdir(contentDir, { mode: 0o700 });
    await unpackArchive(
      archive,
      options.identities,
      join(staging, 'archive.tar.gz'),
      contentDir,
    );
    const manifest = await readManifest(contentDir);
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
      vault = checkVault(
        accountDb,
        options.vaultKey,
        !!options.withoutVaultKey,
      );
      counts = countRecords(accountDb);
    } finally {
      accountDb.close();
    }

    const report = {
      dryRun,
      manifest,
      counts,
      pendingMigrations,
      vault,
      movedAside: null,
    };
    if (dryRun || !target) return report;

    let movedAside: string | null = null;
    if (targetHasData) {
      // Never deleted, and never pruned: the owner removes it when sure.
      const stamp = now.toISOString().replace(/[-:.]/g, '');
      movedAside = `${target}.before-restore-${stamp}`;
      await rename(target, movedAside);
    } else {
      await rmdir(target).catch((error: unknown) => {
        if (!isMissing(error)) throw error;
      });
    }
    // The manifest has been checked; the server does not read it.
    await rm(join(contentDir, MANIFEST_NAME));
    await makePrivate(contentDir);
    await rename(contentDir, target);
    return { ...report, movedAside };
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

async function hasEntries(dir: string): Promise<boolean> {
  try {
    return (await readdir(dir)).length > 0;
  } catch (error) {
    if (isMissing(error)) return false;
    throw error;
  }
}

async function sha256Of(path: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) {
    const bytes: Buffer = chunk;
    hash.update(bytes);
  }
  return hash.digest('hex');
}

async function checkSidecar(archive: string) {
  let sidecar: string;
  try {
    sidecar = await readFile(`${archive}.sha256`, 'utf8');
  } catch (error) {
    if (isMissing(error)) return;
    throw error;
  }
  const expected = sidecar.trim().split(/\s+/)[0];
  if (expected !== (await sha256Of(archive))) {
    throw new BackupError('checksum-mismatch');
  }
}

async function readManifest(contentDir: string): Promise<BackupManifest> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(
      await readFile(join(contentDir, MANIFEST_NAME), 'utf8'),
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
    migrations: parsed.migrations,
    files,
  };
}

async function listFiles(root: string, dir = root): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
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
async function makePrivate(dir: string) {
  await chmod(dir, 0o700);
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) await makePrivate(path);
    else await chmod(path, 0o600);
  }
}
