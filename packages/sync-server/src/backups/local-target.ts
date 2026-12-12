import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, open, readdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { BACKUP_NAME_PATTERN } from './models';

// Where finished backups go. Every target receives ciphertext only. A local
// folder also covers an external disk and an iCloud Drive or Dropbox folder,
// whose own app uploads it. M3 adds an S3-compatible target behind the same
// shape.
export type BackupTarget = {
  /** Writes `name` atomically, with a `<name>.sha256` beside it. */
  put(name: string, body: Readable): Promise<{ size: number; sha256: string }>;
  /** Backup names in the target, oldest first. Other files are ignored. */
  list(): Promise<string[]>;
  /** Deletes a backup and its checksum file. Refuses any other name. */
  remove(name: string): Promise<void>;
  path(name: string): string;
};

export function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

export function createLocalTarget(dir: string): BackupTarget {
  async function writeAtomic(
    name: string,
    write: (tmp: string) => Promise<void>,
  ) {
    const tmp = join(dir, `.${name}.partial`);
    try {
      await write(tmp);
      const handle = await open(tmp, 'r');
      await handle.sync();
      await handle.close();
      await rename(tmp, join(dir, name));
    } catch (error) {
      await rm(tmp, { force: true });
      throw error;
    }
  }

  return {
    async put(name, body) {
      if (!BACKUP_NAME_PATTERN.test(name)) {
        throw new Error('invalid backup name');
      }
      // A folder this creates is the owner's alone. An existing one (an
      // external disk, an iCloud folder) keeps its own permissions.
      await mkdir(dir, { recursive: true, mode: 0o700 });
      const hash = createHash('sha256');
      let size = 0;
      const measure = new Transform({
        transform(chunk: Buffer, _encoding, done) {
          hash.update(chunk);
          size += chunk.length;
          done(null, chunk);
        },
      });
      await writeAtomic(name, tmp =>
        pipeline(body, measure, createWriteStream(tmp, { mode: 0o600 })),
      );
      const sha256 = hash.digest('hex');
      // sha256sum's format, so `shasum -c` checks it without the key.
      await writeAtomic(`${name}.sha256`, async tmp => {
        const handle = await open(tmp, 'wx', 0o600);
        await handle.writeFile(`${sha256}  ${name}\n`);
        await handle.close();
      });
      return { size, sha256 };
    },
    async list() {
      let names: string[];
      try {
        names = await readdir(dir);
      } catch (error) {
        if (isMissing(error)) return [];
        throw error;
      }
      return names.filter(name => BACKUP_NAME_PATTERN.test(name)).sort();
    },
    async remove(name) {
      // Only our own backups: the folder may hold the owner's other files.
      if (!BACKUP_NAME_PATTERN.test(name)) {
        throw new Error('invalid backup name');
      }
      await rm(join(dir, `${name}.sha256`), { force: true });
      await rm(join(dir, name), { force: true });
    },
    path(name) {
      return join(dir, name);
    },
  };
}
