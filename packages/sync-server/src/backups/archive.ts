import { createReadStream, createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';

import { Decrypter, Encrypter } from 'age-encryption';
import * as tar from 'tar';

import { BackupError } from './models';

// A backup is a gzipped tar encrypted with age (https://age-encryption.org)
// to the owner's public keys. The server never holds a private key, and any
// standard age and tar can open a backup: `age -d -i key.txt b.tar.gz.age |
// tar xz`.

const RECIPIENT = /^age1[0-9a-z]+$/;
const IDENTITY = /^AGE-SECRET-KEY-(PQ-)?1[0-9A-Z]+$/;
// The only paths an archive may hold. Anything else is skipped on extract,
// and then fails the manifest check.
const ARCHIVE_PATH =
  /^(manifest\.json|\.migrate|server-files\/account\.sqlite|user-files\/(file-[A-Za-z0-9_-]+\.blob|group-[A-Za-z0-9_-]+\.sqlite))$/;

export function isArchivePath(path: string): boolean {
  return ARCHIVE_PATH.test(path);
}

/** Checks the public keys. A private key here is refused, not used. */
export async function checkRecipients(recipients: string[]): Promise<void> {
  if (recipients.length === 0) throw new BackupError('no-recipients');
  for (const recipient of recipients) {
    if (!RECIPIENT.test(recipient)) {
      throw new BackupError('invalid-recipient');
    }
    try {
      const encrypter = new Encrypter();
      encrypter.addRecipient(recipient);
      await encrypter.encrypt(new Uint8Array(0));
    } catch {
      throw new BackupError('invalid-recipient');
    }
  }
}

/** The private keys in an age identity file: `#` lines are comments. */
export function parseIdentities(text: string): string[] {
  const identities = text
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line !== '' && !line.startsWith('#'));
  if (identities.length === 0 || !identities.every(id => IDENTITY.test(id))) {
    throw new BackupError('invalid-backup-key');
  }
  return identities;
}

function webStream(path: string) {
  // Node's web stream type and the global one age declares are the same
  // object at run time; TypeScript sees two declarations.
  const stream: unknown = Readable.toWeb(createReadStream(path));
  return stream as ReadableStream<Uint8Array>;
}

function nodeStream(stream: ReadableStream<Uint8Array>): Readable {
  const web: unknown = stream;
  return Readable.fromWeb(web as NodeReadableStream<Uint8Array>);
}

/**
 * Tars `paths` (relative to `contentDir`) into `tarFile`, then returns the
 * age ciphertext of it as a stream.
 */
export async function packArchive(
  contentDir: string,
  paths: string[],
  tarFile: string,
  recipients: string[],
): Promise<Readable> {
  await checkRecipients(recipients);
  await tar.c(
    { gzip: true, file: tarFile, cwd: contentDir, portable: true },
    paths,
  );
  const encrypter = new Encrypter();
  for (const recipient of recipients) encrypter.addRecipient(recipient);
  return nodeStream(await encrypter.encrypt(webStream(tarFile)));
}

/**
 * Decrypts `archive` with the owner's private keys into `tarFile`, then
 * extracts it into `contentDir`, regular files on known paths only.
 */
export async function unpackArchive(
  archive: string,
  identities: string[],
  tarFile: string,
  contentDir: string,
): Promise<void> {
  const decrypter = new Decrypter();
  for (const identity of identities) {
    if (!IDENTITY.test(identity)) throw new BackupError('invalid-backup-key');
    decrypter.addIdentity(identity);
  }
  let plain: ReadableStream<Uint8Array>;
  try {
    plain = await decrypter.decrypt(webStream(archive));
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message.startsWith('no identity matched')) {
      throw new BackupError('wrong-backup-key');
    }
    if (message.startsWith('invalid version')) {
      throw new BackupError('not-a-backup');
    }
    throw new BackupError('damaged-archive');
  }
  try {
    // age authenticates every chunk and the end of the stream, so a cut or
    // changed archive fails here.
    await pipeline(
      nodeStream(plain),
      createWriteStream(tarFile, { mode: 0o600 }),
    );
    await tar.x({
      file: tarFile,
      cwd: contentDir,
      strict: true,
      noChmod: true,
      filter: (path, entry) =>
        'type' in entry && entry.type === 'File' && isArchivePath(path),
    });
  } catch {
    throw new BackupError('damaged-archive');
  }
}
