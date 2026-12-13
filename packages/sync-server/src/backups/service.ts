import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import type Database from 'better-sqlite3';

import { checkRecipients, packArchive } from './archive';
import { recordBackup } from './history';
import type { BackupTarget } from './local-target';
import {
  ARCHIVE_MIGRATION_STATE,
  BACKUP_FORMAT,
  BACKUP_FORMAT_VERSION,
  BACKUP_HISTORY,
  MANIFEST_NAME,
} from './models';
import type {
  BackupManifest,
  BackupResult,
  ServerLayout,
  UpgradeLevels,
} from './models';
import { appliedMigrations, describeFile, snapshotServer } from './snapshot';
import {
  BACKUP_STAGING_DIR,
  BACKUP_STAGING_PREFIX,
  removeStaleStaging,
} from './staging';

async function sha256File(path: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) {
    const bytes: Buffer = chunk;
    hash.update(bytes);
  }
  return hash.digest('hex');
}

export function backupName(now: Date, upgrade?: UpgradeLevels): string {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace('.', '');
  const marker = upgrade ? `-pre-upgrade-${upgrade.from}-${upgrade.to}` : '';
  return `big-money-${stamp}${marker}.tar.gz.age`;
}

/** Staging for plaintext, inside the data directory and private to the owner. */
export async function makeStaging(dataDir: string, now = Date.now()) {
  const root = join(dataDir, BACKUP_STAGING_DIR);
  await mkdir(root, { recursive: true, mode: 0o700 });
  await removeStaleStaging(root, BACKUP_STAGING_PREFIX, now);
  return mkdtemp(join(root, BACKUP_STAGING_PREFIX));
}

export type CreateBackupOptions = {
  accountDb: Database.Database;
  layout: ServerLayout;
  /** age public keys (age1…). The server never holds a private key. */
  recipients: string[];
  target: BackupTarget;
  appVersion: string;
  now?: Date;
  /** Set for the backup before an upgrade's migrations: marks its name. */
  upgrade?: UpgradeLevels;
  /**
   * Called as the backup advances, with the bytes handled so far (files
   * snapshotted, then the archive written, then uploaded). A total that
   * stops growing means the backup is stuck.
   */
  onProgress?: (bytes: number) => void;
};

/** Reads a file lazily, adding each chunk's length to the running total. */
async function* countedRead(path: string, add: (bytes: number) => void) {
  for await (const chunk of createReadStream(path)) {
    const bytes: Buffer = chunk;
    add(bytes.length);
    yield bytes;
  }
}

/** Passes chunks through, adding their length to the running total. */
function counting(add: (bytes: number) => void) {
  return new Transform({
    transform(chunk: Buffer, _encoding, done) {
      add(chunk.length);
      done(null, chunk);
    },
  });
}

/** Writes one encrypted backup of the whole server to `target`. */
export async function createBackup({
  accountDb,
  layout,
  recipients,
  target,
  appVersion,
  now = new Date(),
  upgrade,
  onProgress,
}: CreateBackupOptions): Promise<BackupResult> {
  let handled = 0;
  function advance(bytes: number) {
    handled += bytes;
    onProgress?.(handled);
  }
  // Refuse a bad key before copying anything.
  await checkRecipients(recipients);
  const staging = await makeStaging(layout.dataDir, now.getTime());
  try {
    const contentDir = join(staging, 'content');
    const paths = await snapshotServer(accountDb, layout, contentDir);
    const manifest: BackupManifest = {
      format: BACKUP_FORMAT,
      version: BACKUP_FORMAT_VERSION,
      createdAt: now.toISOString(),
      appVersion,
      host: hostname(),
      migrations: paths.includes(ARCHIVE_MIGRATION_STATE)
        ? await appliedMigrations(join(contentDir, ARCHIVE_MIGRATION_STATE))
        : [],
      files: await Promise.all(
        paths.map(async path => {
          const file = await describeFile(contentDir, path);
          advance(file.size);
          return file;
        }),
      ),
    };
    await writeFile(
      join(contentDir, MANIFEST_NAME),
      JSON.stringify(manifest, null, 2),
      { mode: 0o600 },
    );
    const ciphertext = await packArchive(
      contentDir,
      [MANIFEST_NAME, ...paths],
      join(staging, 'archive.tar.gz'),
      recipients,
    );
    // The ciphertext is written and hashed here first, and its hash recorded
    // before upload: a backup in the target is then always one the history
    // knows, even if the server stops right after uploading it.
    const sealed = join(staging, 'archive.tar.gz.age');
    await pipeline(
      ciphertext,
      counting(advance),
      createWriteStream(sealed, { mode: 0o600 }),
    );
    const sha256 = await sha256File(sealed);
    const name = backupName(now, upgrade);
    // Restore trusts a backup only when this history lists it.
    await recordBackup(join(layout.dataDir, BACKUP_HISTORY), {
      sha256,
      name,
      createdAt: manifest.createdAt,
    });
    // Read only as fast as the target takes it, so this counts the upload.
    const put = await target.put(
      name,
      Readable.from(countedRead(sealed, advance)),
    );
    if (put.sha256 !== sha256) throw new Error('backup changed during upload');
    const { size } = put;
    return { name, size, sha256, manifest };
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}
