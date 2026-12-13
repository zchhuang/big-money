import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, open, readdir, rename, rm, stat } from 'node:fs/promises';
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
  /**
   * Backup names in the target, oldest first. Other files are ignored. An
   * iCloud placeholder (`.<name>.icloud`, a file iCloud moved off this disk)
   * counts as the backup it stands for.
   */
  list(): Promise<string[]>;
  /**
   * Deletes a backup and its checksum file, or their iCloud placeholders.
   * Refuses any other name.
   */
  remove(name: string): Promise<void>;
  /** Deletes our `.<name>.partial` files older than a day. */
  removeStalePartials(now: Date): Promise<number>;
  path(name: string): string;
};

/** A partial file this old is from a run that stopped, not a running one. */
export const STALE_PARTIAL_MS = 24 * 60 * 60 * 1000;

// `.big-money-…tar.gz.age.icloud`: iCloud Drive's stand-in for a file it
// moved off this disk.
function icloudPlaceholder(name: string): string {
  return `.${name}.icloud`;
}

// The backup (or checksum) a hidden file belongs to, if it is ours.
function ownedPartial(file: string): boolean {
  const match = /^\.(.+)\.partial$/.exec(file);
  if (!match) return false;
  const name = match[1].replace(/\.sha256$/, '');
  return BACKUP_NAME_PATTERN.test(name);
}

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
      const backups = new Set<string>();
      for (const file of names) {
        const placeholder = /^\.(.+)\.icloud$/.exec(file)?.[1];
        const name = placeholder ?? file;
        if (BACKUP_NAME_PATTERN.test(name)) backups.add(name);
      }
      return [...backups].sort();
    },
    async remove(name) {
      // Only our own backups: the folder may hold the owner's other files.
      if (!BACKUP_NAME_PATTERN.test(name)) {
        throw new Error('invalid backup name');
      }
      for (const file of [
        `${name}.sha256`,
        icloudPlaceholder(`${name}.sha256`),
        name,
        icloudPlaceholder(name),
      ]) {
        await rm(join(dir, file), { force: true });
      }
    },
    async removeStalePartials(now) {
      let names: string[];
      try {
        names = await readdir(dir);
      } catch (error) {
        if (isMissing(error)) return 0;
        throw error;
      }
      let removed = 0;
      for (const file of names.filter(ownedPartial)) {
        // Each file on its own: one gone meanwhile (a run finishing, or the
        // owner tidying up) or unreadable must not stop the rest.
        try {
          const path = join(dir, file);
          const { mtimeMs } = await stat(path);
          if (now.getTime() - mtimeMs < STALE_PARTIAL_MS) continue;
          await rm(path, { force: true });
          removed++;
        } catch {
          continue;
        }
      }
      return removed;
    },
    path(name) {
      return join(dir, name);
    },
  };
}
