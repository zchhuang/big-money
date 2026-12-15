import { randomBytes } from 'node:crypto';
import {
  copyFileSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { gzipSync } from 'node:zlib';

import { Encrypter } from 'age-encryption';
import Database from 'better-sqlite3';
import { load } from 'migrate';
import * as tar from 'tar';

import type { AccountDefinition, Observation, Source } from '#financial/models';
import { createFinancialStore } from '#financial/store';
import { loadMigrationModules, migrationTitles } from '#migrations';
import { createPlaidStore } from '#plaid/store';
import { createVault } from '#plaid/vault';

import { decryptArchive, packArchive, parseIdentities } from './archive';
import { generateBackupKey, writeBackupKey } from './keys';
import { createLocalTarget } from './local-target';
import {
  BACKUP_HISTORY,
  BACKUP_NAME_PATTERN,
  BackupError,
  defaultLayout,
} from './models';
import type { BackupErrorCode, BackupResult } from './models';
import { restoreBackup } from './restore';
import type { RestoreFileOps } from './restore';
import { SERVER_LOCK_FILE, tryAcquireServerLock } from './server-lock';
import { createBackup } from './service';

// The W8.2 restore drill: a seeded server with sealed Plaid tokens and
// financial rows is backed up, wiped and restored, then used.

const PASSWORD = 'correct horse battery';
const EMAIL = 'owner@example.com';
const PLACEHOLDER_TOKEN = 'access-sandbox-placeholder-token';
const BLOB = Buffer.from('demo budget file bytes');
const currency = { code: 'USD', scale: 2 };
const source: Source = { provider: 'plaid', connectionId: 'demo-item' };

const loaders = import.meta.glob<{
  up: () => Promise<void> | void;
  down: () => Promise<void> | void;
}>('../../migrations/*.{ts,js}');
// What the restore CLI passes as the migrations this server knows.
const ALL_MIGRATIONS = migrationTitles();

let root: string;
let dataDir: string;
let backupsDir: string;
let vaultKey: Buffer;
let identity: string;
let recipient: string;

function useServer(dir: string) {
  vi.stubEnv('ACTUAL_DATA_DIR', dir);
  vi.stubEnv('ACTUAL_SERVER_FILES', join(dir, 'server-files'));
  vi.stubEnv('ACTUAL_USER_FILES', join(dir, 'user-files'));
  vi.resetModules();
}

function migrate(dir: string, names: (title: string) => boolean = () => true) {
  return loadMigrationModules(
    Object.fromEntries(
      Object.entries(loaders).filter(([path]) =>
        names(path.slice(path.lastIndexOf('/') + 1).replace(/\.ts$/, '.js')),
      ),
    ),
  ).then(
    migrations =>
      new Promise<void>((resolve, reject) => {
        load({ stateStore: join(dir, '.migrate'), migrations }, (err, set) => {
          if (err) return reject(err);
          set.up(upErr => (upErr ? reject(upErr) : resolve()));
        });
      }),
  );
}

// The signed-up owner's personal profile (stock Actual's anonymous user has
// one too).
function ownerProfile(db: Database.Database): string {
  return db
    .prepare<[], { id: string }>(
      'SELECT profiles.id FROM profiles JOIN user_credentials ON user_credentials.user_id = profiles.personal_user_id',
    )
    .get()!.id;
}

async function accountDb() {
  return (await import('#account-db')).getAccountDb();
}

// A server as the owner uses it: an account, a budget with sync messages,
// a Plaid connection whose token is sealed, and financial records.
async function seedServer(dir: string, { bank = true } = {}) {
  mkdirSync(join(dir, 'server-files'), { recursive: true });
  mkdirSync(join(dir, 'user-files'), { recursive: true });
  await migrate(dir);
  const { signUp } = await import('#auth/service');
  expect(await signUp(EMAIL, PASSWORD, undefined)).toHaveProperty('token');
  const db: Database.Database = (await accountDb()).db;
  const { user_id: userId } = db
    .prepare<[], { user_id: string }>('SELECT user_id FROM user_credentials')
    .get()!;
  db.prepare(
    "INSERT INTO files (id, group_id, sync_version, name, deleted, owner) VALUES ('demo-budget', 'demo-group', 2, 'Demo budget', 0, ?)",
  ).run(userId);
  writeFileSync(join(dir, 'user-files', 'file-demo-budget.blob'), BLOB);
  const group = new Database(
    join(dir, 'user-files', 'group-demo-group.sqlite'),
  );
  group.exec(readFileSync(join(__dirname, '../sql/messages.sql'), 'utf8'));
  group
    .prepare(
      'INSERT INTO messages_binary (timestamp, is_encrypted, content) VALUES (?, 0, ?)',
    )
    .run('2026-12-12T00:00:00.000Z-0000-demo', Buffer.from('demo message'));
  group.close();

  if (!bank) return;
  const profileId = ownerProfile(db);
  createPlaidStore(db, vaultKey, 'sandbox').saveItem(
    profileId,
    'demo-item',
    PLACEHOLDER_TOKEN,
    { institution: 'Demo Bank' },
  );
  const store = createFinancialStore(db, createVault(vaultKey), profileId);
  const definition: AccountDefinition = {
    name: 'Demo checking',
    currency,
    type: 'bank',
  };
  const accountId = store.registerAccount(source, 'account-1', definition).id;
  const observation: Observation = {
    externalId: 'purchase-1',
    sourceAccountId: 'account-1',
    accountId,
    version: 1,
    observedAt: '2026-12-11T12:00:00Z',
    date: '2026-12-11',
    amount: { ...currency, minor: '-1299' },
    description: 'Fixture merchant',
    status: 'posted',
    verification: 'verified',
    raw: { source: 'fixture' },
  };
  store.ingest(source, [observation]);
}

async function backUp(): Promise<BackupResult> {
  return createBackup({
    accountDb: (await accountDb()).db,
    layout: defaultLayout(dataDir),
    recipients: [recipient],
    target: createLocalTarget(backupsDir),
    appVersion: 'test',
  });
}

async function wipe() {
  (await accountDb()).close();
  rmSync(dataDir, { recursive: true, force: true });
}

function restoreOptions(archive: string) {
  return {
    archive,
    identities: [identity],
    target: dataDir,
    vaultKey,
    knownMigrations: ALL_MIGRATIONS,
    // A wiped server has no backup history, so the owner confirms. The
    // provenance tests below take this away.
    confirmUnknown: async () => true,
  };
}

// Decrypts and extracts every entry of a backup, as an attacker holding the
// public key and an old backup could not, but a test can.
async function unpackAll(archive: string, dir: string) {
  mkdirSync(dir, { recursive: true });
  const tarFile = join(dir, '..', `${Date.now()}-plain.tar.gz`);
  await decryptArchive(archive, [identity], tarFile);
  await tar.x({ file: tarFile, cwd: dir });
}

async function expectCode(promise: Promise<unknown>, code: BackupErrorCode) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(BackupError);
  expect(error).toHaveProperty('code', code);
}

function mode(path: string) {
  return statSync(path).mode & 0o777;
}

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'bm-backup-'));
  dataDir = join(root, 'data');
  backupsDir = join(root, 'backups');
  vaultKey = randomBytes(32);
  ({ identity, recipient } = await generateBackupKey());
  useServer(dataDir);
});

afterEach(async () => {
  try {
    (await import('#account-db')).getAccountDb().close();
  } catch {
    // already closed by the test
  }
  vi.unstubAllEnvs();
  vi.resetModules();
  rmSync(root, { recursive: true, force: true });
});

describe('restore drill', () => {
  it('brings a wiped server back: sign-in, budgets, financial data and sealed Plaid tokens', async () => {
    await seedServer(dataDir);
    const backup = await backUp();
    expect(backup.name).toMatch(BACKUP_NAME_PATTERN);
    expect(backup.manifest.migrations).toEqual(ALL_MIGRATIONS);

    await wipe();
    expect(existsSync(dataDir)).toBe(false);

    const report = await restoreBackup(
      restoreOptions(join(backupsDir, backup.name)),
    );
    expect(report).toMatchObject({
      dryRun: false,
      vault: 'opened',
      pendingMigrations: [],
      movedAside: null,
      provenance: 'unknown',
      counts: {
        accounts: 1,
        budgets: 1,
        // The owner's and stock Actual's anonymous user's.
        profiles: 2,
        bankConnections: 1,
        financialAccounts: 1,
        financialTransactions: 1,
      },
    });

    // The restored server starts as it would: migrations, then requests.
    useServer(dataDir);
    await migrate(dataDir);
    const { logIn } = await import('#auth/service');
    expect(await logIn(EMAIL, PASSWORD)).toHaveProperty('token');
    expect(await logIn(EMAIL, 'wrong password')).toEqual({
      error: 'invalid-login',
    });

    const db: Database.Database = (await accountDb()).db;
    expect(db.prepare('SELECT id, group_id, name FROM files').all()).toEqual([
      { id: 'demo-budget', group_id: 'demo-group', name: 'Demo budget' },
    ]);
    expect(
      readFileSync(join(dataDir, 'user-files', 'file-demo-budget.blob')),
    ).toEqual(BLOB);
    const group = new Database(
      join(dataDir, 'user-files', 'group-demo-group.sqlite'),
      { readonly: true },
    );
    expect(group.prepare('SELECT content FROM messages_binary').all()).toEqual([
      { content: Buffer.from('demo message') },
    ]);
    group.close();

    const profileId = ownerProfile(db);
    expect(
      createPlaidStore(db, vaultKey, 'sandbox').token(profileId, 'demo-item'),
    ).toBe(PLACEHOLDER_TOKEN);
    const store = createFinancialStore(db, createVault(vaultKey), profileId);
    expect(store.transactions()).toEqual([
      expect.objectContaining({ description: 'Fixture merchant' }),
    ]);
  });

  it('keeps the archive, its folder and the restored data private to the owner', async () => {
    await seedServer(dataDir, { bank: false });
    const backup = await backUp();
    expect(mode(backupsDir)).toBe(0o700);
    expect(mode(join(backupsDir, backup.name))).toBe(0o600);
    expect(mode(join(backupsDir, `${backup.name}.sha256`))).toBe(0o600);
    // No plaintext staging is left behind.
    expect(readdirSync(join(dataDir, '.backup-tmp'))).toEqual([]);

    await wipe();
    await restoreBackup(restoreOptions(join(backupsDir, backup.name)));
    expect(mode(dataDir)).toBe(0o700);
    expect(readdirSync(dataDir).sort()).toEqual([
      '.migrate',
      SERVER_LOCK_FILE,
      'server-files',
      'user-files',
    ]);
    expect(mode(join(dataDir, 'server-files'))).toBe(0o700);
    expect(mode(join(dataDir, 'server-files', 'account.sqlite'))).toBe(0o600);
    expect(mode(join(dataDir, 'user-files', 'file-demo-budget.blob'))).toBe(
      0o600,
    );
  });

  it('restores a backup from an older server version, whose migrations run on start', async () => {
    const newest = ALL_MIGRATIONS.slice(-2);
    mkdirSync(join(dataDir, 'server-files'), { recursive: true });
    mkdirSync(join(dataDir, 'user-files'), { recursive: true });
    await migrate(dataDir, title => !newest.includes(title));
    const { signUp } = await import('#auth/service');
    expect(await signUp(EMAIL, PASSWORD, undefined)).toHaveProperty('token');
    const backup = await backUp();
    expect(backup.manifest.migrations).toEqual(
      ALL_MIGRATIONS.filter(title => !newest.includes(title)),
    );

    await wipe();
    const report = await restoreBackup(
      restoreOptions(join(backupsDir, backup.name)),
    );
    expect(report.pendingMigrations).toEqual(newest);

    useServer(dataDir);
    await migrate(dataDir);
    const { logIn } = await import('#auth/service');
    expect(await logIn(EMAIL, PASSWORD)).toHaveProperty('token');
  });

  it('checks everything in a dry run and writes nothing to the target', async () => {
    await seedServer(dataDir);
    const backup = await backUp();
    const target = join(root, 'not-created');
    const report = await restoreBackup({
      ...restoreOptions(join(backupsDir, backup.name)),
      target,
      dryRun: true,
    });
    expect(report).toMatchObject({ dryRun: true, vault: 'opened' });
    expect(report.counts.financialTransactions).toBe(1);
    expect(existsSync(target)).toBe(false);
  });
});

describe('restore refuses', () => {
  let archive: string;

  beforeEach(async () => {
    await seedServer(dataDir);
    archive = join(backupsDir, (await backUp()).name);
    await wipe();
  });

  it('a backup key that is not one of its recipients', async () => {
    const other = await generateBackupKey();
    await expectCode(
      restoreBackup({
        ...restoreOptions(archive),
        identities: [other.identity],
      }),
      'wrong-backup-key',
    );
    expect(existsSync(dataDir)).toBe(false);
  });

  it('a public key, or anything else, given as the private key', async () => {
    await expectCode(
      restoreBackup({ ...restoreOptions(archive), identities: [recipient] }),
      'invalid-backup-key',
    );
  });

  it('a wrong vault key, with a clear error', async () => {
    await expectCode(
      restoreBackup({ ...restoreOptions(archive), vaultKey: randomBytes(32) }),
      'vault-key-wrong',
    );
    expect(existsSync(dataDir)).toBe(false);
  });

  it('a missing vault key, unless the owner restores without it on purpose', async () => {
    await expectCode(
      restoreBackup({ ...restoreOptions(archive), vaultKey: null }),
      'vault-key-missing',
    );
    const report = await restoreBackup({
      ...restoreOptions(archive),
      vaultKey: null,
      withoutVaultKey: true,
    });
    expect(report.vault).toBe('skipped');
  });

  it('a truncated archive', async () => {
    const bytes = readFileSync(archive);
    writeFileSync(archive, bytes.subarray(0, bytes.length - 64));
    // Against its checksum file first.
    await expectCode(
      restoreBackup(restoreOptions(archive)),
      'checksum-mismatch',
    );
    // And by age itself, when the checksum file is gone too.
    rmSync(`${archive}.sha256`);
    await expectCode(restoreBackup(restoreOptions(archive)), 'damaged-archive');
    expect(existsSync(dataDir)).toBe(false);
  });

  it('an archive whose manifest checksum does not match a file', async () => {
    // Re-pack the backup with one checksum changed, encrypted to the same
    // key, as someone holding the public key could.
    const work = join(root, 'tamper');
    const content = join(work, 'content');
    await unpackAll(archive, content);
    const manifestPath = join(content, 'manifest.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    manifest.files[0].sha256 = '0'.repeat(64);
    writeFileSync(manifestPath, JSON.stringify(manifest));
    const tampered = join(work, 'big-money-20261212T000000000Z.tar.gz.age');
    await pipeline(
      await packArchive(
        content,
        [
          'manifest.json',
          ...manifest.files.map((f: { path: string }) => f.path),
        ],
        join(work, 'out.tar.gz'),
        [recipient],
      ),
      createWriteStream(tampered),
    );
    await expectCode(
      restoreBackup(restoreOptions(tampered)),
      'checksum-mismatch',
    );
  });

  it('a non-empty target without --replace, and moves it aside with it', async () => {
    mkdirSync(dataDir);
    writeFileSync(join(dataDir, 'keep-me'), 'old data');
    await expectCode(
      restoreBackup(restoreOptions(archive)),
      'target-not-empty',
    );
    expect(readFileSync(join(dataDir, 'keep-me'), 'utf8')).toBe('old data');

    const report = await restoreBackup({
      ...restoreOptions(archive),
      replace: true,
    });
    // Inside the folder, so it works when the folder is a mount point.
    expect(report.movedAside).toMatch(
      new RegExp(`^${dataDir}/\\.before-restore-\\d{8}T\\d{9}Z$`),
    );
    expect(readFileSync(join(report.movedAside!, 'keep-me'), 'utf8')).toBe(
      'old data',
    );
    expect(existsSync(join(dataDir, 'server-files', 'account.sqlite'))).toBe(
      true,
    );
  });

  it('nothing over a target that holds only the default backup folder, and keeps that folder out of --replace', async () => {
    // The default folder (M2.1) is <data>/backups, so a restore onto the
    // same data folder reads its archive from inside the target.
    const inside = join(dataDir, 'backups');
    mkdirSync(inside, { recursive: true });
    const name = basename(archive);
    copyFileSync(archive, join(inside, name));
    copyFileSync(`${archive}.sha256`, join(inside, `${name}.sha256`));

    const report = await restoreBackup(restoreOptions(join(inside, name)));
    expect(report.movedAside).toBeNull();
    expect(existsSync(join(dataDir, 'server-files', 'account.sqlite'))).toBe(
      true,
    );

    const again = await restoreBackup({
      ...restoreOptions(join(inside, name)),
      replace: true,
    });
    // The old data moved aside; the backups stayed where they were.
    expect(readdirSync(again.movedAside!)).not.toContain('backups');
    expect(readdirSync(inside)).toEqual([name, `${name}.sha256`]);
  });

  it('anything a BACKUP_DIR inside the data folder holds, and refuses one that would move aside with its parent', async () => {
    // A BACKUP_DIR of any name at the top of the data folder stays put.
    const custom = join(dataDir, 'nightly');
    mkdirSync(custom, { recursive: true });
    const name = basename(archive);
    copyFileSync(archive, join(custom, name));
    writeFileSync(join(custom, 'older.tar.gz.age'), 'an older backup');
    writeFileSync(join(dataDir, 'old-data'), 'old');
    const restored = await restoreBackup({
      ...restoreOptions(archive),
      replace: true,
      keep: [custom],
    });
    expect(readdirSync(restored.movedAside!)).toEqual(['old-data']);
    expect(readdirSync(custom).sort()).toEqual(
      [name, 'older.tar.gz.age'].sort(),
    );

    // A BACKUP_DIR deeper inside: refused, and nothing moves.
    const nested = join(dataDir, 'server-files', 'backups');
    mkdirSync(nested, { recursive: true });
    const before = readdirSync(dataDir).sort();
    await expectCode(
      restoreBackup({
        ...restoreOptions(archive),
        replace: true,
        keep: [nested],
      }),
      'backups-inside-data',
    );
    expect(readdirSync(dataDir).sort()).toEqual(before);
  });

  it('the backup being restored when it lies at the top of the target', async () => {
    mkdirSync(dataDir);
    const top = join(dataDir, basename(archive));
    copyFileSync(archive, top);
    writeFileSync(join(dataDir, 'old-data'), 'old');
    const report = await restoreBackup({
      ...restoreOptions(top),
      replace: true,
    });
    expect(readdirSync(report.movedAside!)).toEqual(['old-data']);
    expect(existsSync(top)).toBe(true);
  });

  it('a backup from a newer server version', async () => {
    await expectCode(
      restoreBackup({
        ...restoreOptions(archive),
        knownMigrations: ALL_MIGRATIONS.slice(0, -1),
      }),
      'unknown-migration',
    );
  });

  it('a file that is not a backup', async () => {
    const other = join(root, 'big-money-20261212T000000000Z.tar.gz.age');
    writeFileSync(other, 'not an age file\n');
    await expectCode(restoreBackup(restoreOptions(other)), 'not-a-backup');
  });
});

describe('backup keys', () => {
  it('refuses to back up without a public key, or to a private key', async () => {
    await seedServer(dataDir, { bank: false });
    const target = createLocalTarget(backupsDir);
    const base = {
      accountDb: (await accountDb()).db,
      layout: defaultLayout(dataDir),
      target,
      appVersion: 'test',
    };
    await expectCode(
      createBackup({ ...base, recipients: [] }),
      'no-recipients',
    );
    await expectCode(
      createBackup({ ...base, recipients: [identity] }),
      'invalid-recipient',
    );
    expect(await target.list()).toEqual([]);
  });

  it('writes a key file only once, readable only by the owner, and prints only the public key', async () => {
    const path = join(root, 'backup-key.txt');
    const printed = await writeBackupKey(path);
    expect(printed).toMatch(/^age1/);
    expect(mode(path)).toBe(0o600);
    const [privateKey] = parseIdentities(readFileSync(path, 'utf8'));
    expect(privateKey).toMatch(/^AGE-SECRET-KEY-1/);
    expect(printed).not.toContain(privateKey);
    await expect(writeBackupKey(path)).rejects.toThrow();
  });
});

describe('restore trusts only backups this server recorded', () => {
  let backup: BackupResult;
  let archive: string;

  beforeEach(async () => {
    await seedServer(dataDir, { bank: false });
    backup = await backUp();
    archive = join(backupsDir, backup.name);
    (await accountDb()).close();
  });

  it('refuses an unrecorded backup unless the owner confirms, showing when and where it was made', async () => {
    rmSync(dataDir, { recursive: true });
    const refused = restoreBackup({
      ...restoreOptions(archive),
      confirmUnknown: undefined,
    });
    await expectCode(refused, 'unknown-backup');
    await expect(refused).rejects.toThrow(
      `made ${backup.manifest.createdAt} on "${hostname()}"`,
    );
    expect(existsSync(dataDir)).toBe(false);

    const asked: unknown[] = [];
    await expectCode(
      restoreBackup({
        ...restoreOptions(archive),
        confirmUnknown: async shown => {
          asked.push(shown);
          return false;
        },
      }),
      'restore-declined',
    );
    expect(asked).toEqual([
      {
        createdAt: backup.manifest.createdAt,
        host: hostname(),
        appVersion: 'test',
      },
    ]);
    expect(existsSync(dataDir)).toBe(false);

    const dryRun = await restoreBackup({
      ...restoreOptions(archive),
      confirmUnknown: undefined,
      dryRun: true,
    });
    expect(dryRun.provenance).toBe('unknown');

    const confirmed = await restoreBackup(restoreOptions(archive));
    expect(confirmed.provenance).toBe('unknown');
  });

  it('restores a backup the server recorded without asking, and keeps the history', async () => {
    const history = readFileSync(join(dataDir, BACKUP_HISTORY), 'utf8');
    expect(history).toContain(`${backup.sha256}  ${backup.name}`);
    const report = await restoreBackup({
      ...restoreOptions(archive),
      confirmUnknown: undefined,
      replace: true,
    });
    expect(report.provenance).toBe('recorded');
    expect(readFileSync(join(dataDir, BACKUP_HISTORY), 'utf8')).toBe(history);
  });

  it('knows a backup whose upload went through but was never confirmed', async () => {
    // The connection drops after the target stored the archive: the server
    // never hears back, but the backup is its own.
    const local = createLocalTarget(backupsDir);
    let stored = '';
    useServer(dataDir);
    await expect(
      createBackup({
        accountDb: (await accountDb()).db,
        layout: defaultLayout(dataDir),
        recipients: [recipient],
        target: {
          ...local,
          async put(name, body) {
            await local.put(name, body);
            stored = name;
            throw new Error('connection reset');
          },
        },
        appVersion: 'test',
      }),
    ).rejects.toThrow('connection reset');
    (await accountDb()).close();
    const report = await restoreBackup({
      ...restoreOptions(join(backupsDir, stored)),
      confirmUnknown: undefined,
      replace: true,
    });
    expect(report.provenance).toBe('recorded');
  });

  it('refuses a backup planted in the backup folder by someone holding the public key', async () => {
    // A valid archive and checksum file, re-encrypted to the public key.
    const content = join(root, 'forged');
    await unpackAll(archive, content);
    const manifest = JSON.parse(
      readFileSync(join(content, 'manifest.json'), 'utf8'),
    );
    const forgedName = 'big-money-20261213T000000000Z.tar.gz.age';
    await createLocalTarget(backupsDir).put(
      forgedName,
      await packArchive(
        content,
        [
          'manifest.json',
          ...manifest.files.map((f: { path: string }) => f.path),
        ],
        join(root, 'forged.tar.gz'),
        [recipient],
      ),
    );
    const before = readFileSync(
      join(dataDir, 'server-files', 'account.sqlite'),
    );
    await expectCode(
      restoreBackup({
        ...restoreOptions(join(backupsDir, forgedName)),
        confirmUnknown: undefined,
        replace: true,
      }),
      'unknown-backup',
    );
    expect(
      readFileSync(join(dataDir, 'server-files', 'account.sqlite')),
    ).toEqual(before);
  });
});

describe('a failed --replace leaves the old data in place', () => {
  let archive: string;
  let before: Buffer;

  beforeEach(async () => {
    await seedServer(dataDir, { bank: false });
    archive = join(backupsDir, (await backUp()).name);
    (await accountDb()).close();
    // Changed after the backup, so the old data is told apart from it.
    writeFileSync(join(dataDir, 'newer-than-backup'), 'old data');
    before = readFileSync(join(dataDir, 'server-files', 'account.sqlite'));
  });

  function injected(): Promise<never> {
    return Promise.reject(
      Object.assign(new Error('injected'), { code: 'EIO' }),
    );
  }

  type Move = { from: string; to: string };
  const realRename: RestoreFileOps['rename'] = async (from, to) => {
    const { rename } = await import('node:fs/promises');
    return rename(from, to);
  };

  // Fails the renames `fails` picks; the rest happen.
  function failRename(
    fails: (move: Move) => boolean,
  ): RestoreFileOps['rename'] {
    return (from, to) =>
      fails({ from, to }) ? injected() : realRename(from, to);
  }
  const intoAside = ({ to }: Move) => to.includes('/.before-restore-');
  const outOfAside = ({ from }: Move) => from.includes('/.before-restore-');
  const outOfStaging = ({ from }: Move) =>
    from.includes('/.big-money-restore-');
  // The second staged entry: one is already in place when this fails.
  function secondOutOfStaging() {
    let seen = 0;
    return (move: Move) => outOfStaging(move) && ++seen === 2;
  }

  function leftovers() {
    return readdirSync(dataDir).filter(
      name =>
        name.startsWith('.before-restore-') ||
        name.startsWith('.big-money-restore-'),
    );
  }

  it.each<[string, () => Partial<RestoreFileOps>]>([
    ['removing the manifest', () => ({ rm: injected })],
    ['making the files private', () => ({ chmod: injected })],
    ['copying the backup history', () => ({ copyFile: injected })],
    ['moving the old data aside', () => ({ rename: failRename(intoAside) })],
    [
      'moving the first restored entry into place',
      () => ({ rename: failRename(outOfStaging) }),
    ],
    [
      'moving a later restored entry into place',
      () => ({ rename: failRename(secondOutOfStaging()) }),
    ],
  ])('when %s fails', async (_step, fileOps) => {
    await expectCode(
      restoreBackup({
        ...restoreOptions(archive),
        replace: true,
        fileOps: fileOps(),
      }),
      'restore-failed',
    );
    expect(readFileSync(join(dataDir, 'newer-than-backup'), 'utf8')).toBe(
      'old data',
    );
    expect(
      readFileSync(join(dataDir, 'server-files', 'account.sqlite')),
    ).toEqual(before);
    expect(leftovers()).toEqual([]);
  });

  it('says where the old data is when it cannot be put back', async () => {
    const failsInPlace = secondOutOfStaging();
    const failed = restoreBackup({
      ...restoreOptions(archive),
      replace: true,
      fileOps: {
        rename: failRename(move => failsInPlace(move) || outOfAside(move)),
      },
    });
    await expectCode(failed, 'restore-rollback-failed');
    const [aside] = leftovers().filter(name =>
      name.startsWith('.before-restore-'),
    );
    expect(aside).toBeDefined();
    await expect(failed).rejects.toThrow(
      `old data is in ${join(dataDir, aside)}`,
    );
    expect(
      readFileSync(join(dataDir, aside, 'newer-than-backup'), 'utf8'),
    ).toBe('old data');
  });

  it('works when the folder itself cannot be renamed, as a mount point', async () => {
    // Docker's /data: renaming it, or onto it, fails with EBUSY.
    const report = await restoreBackup({
      ...restoreOptions(archive),
      replace: true,
      fileOps: {
        rename: (from, to) =>
          from === dataDir || to === dataDir
            ? Promise.reject(
                Object.assign(new Error('busy'), { code: 'EBUSY' }),
              )
            : realRename(from, to),
      },
    });
    expect(report.movedAside?.startsWith(`${dataDir}/`)).toBe(true);
    expect(existsSync(join(dataDir, 'newer-than-backup'))).toBe(false);
    expect(
      readFileSync(join(report.movedAside!, 'newer-than-backup'), 'utf8'),
    ).toBe('old data');
  });
});

describe('restore refuses a running server', () => {
  let archive: string;

  beforeEach(async () => {
    await seedServer(dataDir, { bank: false });
    archive = join(backupsDir, (await backUp()).name);
    (await accountDb()).close();
  });

  // Three restores in one test take about 5 seconds on a CI runner, which is
  // the default limit.
  it('while the server holds the data folder, and holds it while restoring', async () => {
    const server = tryAcquireServerLock(dataDir);
    expect(server).not.toBeNull();
    const before = readFileSync(
      join(dataDir, 'server-files', 'account.sqlite'),
    );
    const refused = restoreBackup({
      ...restoreOptions(archive),
      replace: true,
    });
    await expectCode(refused, 'server-running');
    await expect(refused).rejects.toThrow('Stop the server first');
    expect(
      readFileSync(join(dataDir, 'server-files', 'account.sqlite')),
    ).toEqual(before);
    // A dry run does not touch the target, so it may run.
    await expect(
      restoreBackup({ ...restoreOptions(archive), dryRun: true }),
    ).resolves.toMatchObject({ dryRun: true });

    // Once the server stops, the restore runs, and a server cannot start
    // while it does.
    server?.release();
    let startedDuringRestore: boolean | undefined;
    await restoreBackup({
      ...restoreOptions(archive),
      replace: true,
      fileOps: {
        chmod: async (path, mode) => {
          const lock = tryAcquireServerLock(dataDir);
          startedDuringRestore = lock !== null;
          lock?.release();
          const { chmod } = await import('node:fs/promises');
          return chmod(path, mode);
        },
      },
    });
    expect(startedDuringRestore).toBe(false);
    // And gives the folder back.
    const after = tryAcquireServerLock(dataDir);
    expect(after).not.toBeNull();
    after?.release();
  }, 30_000);
});

describe('restore refuses hostile archives', () => {
  let archive: string;

  beforeEach(async () => {
    await seedServer(dataDir, { bank: false });
    archive = join(backupsDir, (await backUp()).name);
    await wipe();
  });

  function entry(
    path: string,
    body: Buffer,
    type: 'File' | 'SymbolicLink' | 'Link' = 'File',
    linkpath?: string,
  ): Buffer {
    const header = new tar.Header({
      path,
      mode: 0o600,
      uid: 0,
      gid: 0,
      size: type === 'File' ? body.length : 0,
      mtime: new Date(0),
      type,
      linkpath,
    });
    const block = Buffer.alloc(512);
    header.encode(block, 0);
    if (type !== 'File') return block;
    const padding = Buffer.alloc((512 - (body.length % 512)) % 512);
    return Buffer.concat([block, body, padding]);
  }

  // The real backup's entries plus `extra`, as raw tar blocks, encrypted to
  // the owner's public key: what someone holding that key could make.
  async function forge(
    extra: Buffer[],
    replace: Record<string, Buffer> = {},
  ): Promise<string> {
    const content = join(root, `real-${Math.random()}`);
    await unpackAll(archive, content);
    const manifest = JSON.parse(
      readFileSync(join(content, 'manifest.json'), 'utf8'),
    );
    const paths: string[] = [
      'manifest.json',
      ...manifest.files.map((f: { path: string }) => f.path),
    ];
    const blocks = paths.map(path =>
      entry(path, replace[path] ?? readFileSync(join(content, path))),
    );
    const tarball = gzipSync(
      Buffer.concat([...blocks, ...extra, Buffer.alloc(1024)]),
    );
    const encrypter = new Encrypter();
    encrypter.addRecipient(recipient);
    const forged = join(root, `forged-${Math.random()}.tar.gz.age`);
    writeFileSync(forged, await encrypter.encrypt(tarball));
    return forged;
  }

  it('restores a forged copy with nothing added (the forgery itself works)', async () => {
    await expect(
      restoreBackup(restoreOptions(await forge([]))),
    ).resolves.toMatchObject({ provenance: 'unknown' });
  });

  const evil = Buffer.from('not yours');
  it.each<[string, () => Buffer[]]>([
    ['a path that climbs out with ..', () => [entry('../escaped', evil)]],
    ['an absolute path', () => [entry('/tmp/big-money-absolute', evil)]],
    [
      'a symbolic link on a backup path',
      () => [
        entry('user-files/file-evil.blob', evil, 'SymbolicLink', '/etc/passwd'),
      ],
    ],
    [
      'a hard link on a backup path',
      () => [
        entry(
          'user-files/file-evil.blob',
          evil,
          'Link',
          'server-files/account.sqlite',
        ),
      ],
    ],
    ['a repeated entry', () => [entry('server-files/account.sqlite', evil)]],
  ])('%s', async (_case, extra) => {
    await expectCode(
      restoreBackup(restoreOptions(await forge(extra()))),
      'unsafe-archive',
    );
    expect(existsSync(dataDir)).toBe(false);
    expect(existsSync(join(root, 'escaped'))).toBe(false);
  });

  it('an entry the manifest does not list', async () => {
    await expectCode(
      restoreBackup(
        restoreOptions(
          await forge([entry('user-files/file-extra.blob', evil)]),
        ),
      ),
      'checksum-mismatch',
    );
    expect(existsSync(dataDir)).toBe(false);
  });

  it('an entry larger than the manifest says, before writing it', async () => {
    const huge = Buffer.alloc(4 * 1024 * 1024, 1);
    await expectCode(
      restoreBackup(
        restoreOptions(
          await forge([], { 'user-files/file-demo-budget.blob': huge }),
        ),
      ),
      'size-mismatch',
    );
    expect(existsSync(dataDir)).toBe(false);
  });
});

describe('plaintext staging', () => {
  it('removes staging a crash left behind, but not a recent one', async () => {
    const { utimesSync } = await import('node:fs');
    await seedServer(dataDir, { bank: false });
    const staging = join(dataDir, '.backup-tmp');
    const old = join(staging, 'run-crashed');
    const recent = join(staging, 'run-still-going');
    const restoreLeftover = join(dataDir, '.big-money-restore-crashed');
    for (const dir of [old, recent, restoreLeftover]) {
      mkdirSync(dir, { recursive: true });
    }
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
    utimesSync(old, twoHoursAgo, twoHoursAgo);
    utimesSync(restoreLeftover, twoHoursAgo, twoHoursAgo);

    const backup = await backUp();
    expect(readdirSync(staging)).toEqual(['run-still-going']);

    await restoreBackup({
      ...restoreOptions(join(backupsDir, backup.name)),
      replace: true,
    });
    expect(existsSync(restoreLeftover)).toBe(false);
  });
});
