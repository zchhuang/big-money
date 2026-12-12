import { randomBytes } from 'node:crypto';
import {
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
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';

import Database from 'better-sqlite3';
import { load } from 'migrate';

import type { AccountDefinition, Observation, Source } from '#financial/models';
import { createFinancialStore } from '#financial/store';
import { loadMigrationModules, migrationTitles } from '#migrations';
import { createPlaidStore } from '#plaid/store';
import { createVault } from '#plaid/vault';

import { packArchive, parseIdentities, unpackArchive } from './archive';
import { generateBackupKey, writeBackupKey } from './keys';
import { createLocalTarget } from './local-target';
import { BACKUP_NAME_PATTERN, BackupError, defaultLayout } from './models';
import type { BackupErrorCode, BackupResult } from './models';
import { restoreBackup } from './restore';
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
  };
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
    mkdirSync(content, { recursive: true });
    await unpackArchive(archive, [identity], join(work, 'in.tar.gz'), content);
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
    expect(report.movedAside).toMatch(/data\.before-restore-\d{8}T\d{9}Z$/);
    expect(readFileSync(join(report.movedAside!, 'keep-me'), 'utf8')).toBe(
      'old data',
    );
    expect(existsSync(join(dataDir, 'server-files', 'account.sqlite'))).toBe(
      true,
    );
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
