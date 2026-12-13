import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';

import { createLocalTarget } from './local-target';
import type { OffsiteConfig } from './offsite-config';
import { startS3Stub } from './s3-stub';
import type { S3Stub } from './s3-stub';
import { createS3Target, OffsiteError } from './s3-target';
import { backupName } from './service';

// The same contract for both places a backup goes (W8.2 M3): BACKUP_DIR and
// the off-site bucket, the latter against an S3 stub that checks signatures
// as a provider does.

const CREDENTIALS = {
  accessKeyId: 'fixture-key-id',
  secretAccessKey: 'fixture-secret-0f3a9c',
  region: 'us-west-004',
};
const BUCKET = 'demo-big-money-backups';

let root: string;
let stub: S3Stub;

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'bm-targets-'));
  stub = await startS3Stub(BUCKET, CREDENTIALS);
});

afterEach(async () => {
  await stub.close();
  rmSync(root, { recursive: true, force: true });
});

function offsiteConfig(overrides: Partial<OffsiteConfig> = {}): OffsiteConfig {
  return {
    endpoint: new URL(stub.endpoint),
    bucket: BUCKET,
    ...CREDENTIALS,
    ...overrides,
  };
}

function sha256(bytes: Buffer) {
  return createHash('sha256').update(bytes).digest('hex');
}

// What each contract test needs of a target, over its own API.
type Place = {
  write(name: string, bytes: Buffer): Promise<void>;
  list(): Promise<string[]>;
  remove(name: string): Promise<unknown>;
  /** Every file or key in the place, ours or not. */
  raw(): string[];
  /** Puts a file that is not ours into the place. */
  plant(key: string): void;
};

const places: Array<[string, () => Place]> = [
  [
    'BACKUP_DIR',
    () => {
      const dir = join(root, 'backups');
      mkdirSync(dir);
      const target = createLocalTarget(dir);
      return {
        write: async (name, bytes) => {
          await target.put(name, Readable.from([bytes]));
        },
        list: () => target.list(),
        remove: name => target.remove(name),
        raw: () => readdirSync(dir).sort(),
        plant: key => writeFileSync(join(dir, key), 'mine'),
      };
    },
  ],
  [
    'the off-site bucket',
    () => {
      const target = createS3Target(offsiteConfig());
      return {
        write: async (name, bytes) => {
          const path = join(root, name);
          writeFileSync(path, bytes);
          await target.putFile(name, path, sha256(bytes));
        },
        list: () => target.list(),
        remove: name => target.remove(name),
        raw: () => [...stub.objects.keys()].sort(),
        plant: key => stub.objects.set(key, Buffer.from('mine')),
      };
    },
  ],
];

describe.each(places)('a backup target: %s', (_name, make) => {
  const older = backupName(new Date('2026-12-11T03:00:00.000Z'));
  const newer = backupName(new Date('2026-12-12T03:00:00.000Z'));

  it('keeps each backup with its checksum, and lists only backups, oldest first', async () => {
    const place = make();
    await place.write(newer, Buffer.from('newer ciphertext'));
    await place.write(older, Buffer.from('older ciphertext'));
    place.plant('notes.txt');
    place.plant('big-money-latest.tar.gz.age');
    expect(await place.list()).toEqual([older, newer]);
    expect(place.raw()).toEqual(
      expect.arrayContaining([
        older,
        `${older}.sha256`,
        newer,
        `${newer}.sha256`,
      ]),
    );
  });

  it('removes a backup with its checksum, and nothing else', async () => {
    const place = make();
    await place.write(older, Buffer.from('older ciphertext'));
    await place.write(newer, Buffer.from('newer ciphertext'));
    place.plant('notes.txt');
    await place.remove(older);
    expect(await place.list()).toEqual([newer]);
    expect(place.raw()).toEqual([newer, `${newer}.sha256`, 'notes.txt'].sort());
  });

  it('refuses to remove, or write, a name that is not a backup', async () => {
    const place = make();
    place.plant('notes.txt');
    await expect(place.remove('notes.txt')).rejects.toThrow(
      'invalid backup name',
    );
    await expect(place.write('notes.txt', Buffer.from('x'))).rejects.toThrow(
      'invalid backup name',
    );
    expect(place.raw()).toEqual(['notes.txt']);
  });
});

describe('the off-site bucket', () => {
  const name = backupName(new Date('2026-12-12T03:00:00.000Z'));

  it('signs every request: a wrong secret is refused, with only its status', async () => {
    const target = createS3Target(
      offsiteConfig({ secretAccessKey: 'not-the-secret' }),
    );
    const error = await target.list().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(OffsiteError);
    expect(error).toMatchObject({ status: 403 });
    expect(String(error)).toBe('OffsiteError: Off-site list failed (403)');
  });

  it('refuses an upload whose bytes do not match the checksum it was signed with', async () => {
    const path = join(root, name);
    writeFileSync(path, 'ciphertext damaged on this disk');
    const target = createS3Target(offsiteConfig());
    await expect(
      target.putFile(name, path, sha256(Buffer.from('ciphertext as written'))),
    ).rejects.toMatchObject({ status: 400 });
    expect(stub.objects.size).toBe(0);
  });

  it('lists past a page of keys', async () => {
    stub.pageSize = 2;
    const names = [1, 2, 3, 4, 5].map(day =>
      backupName(new Date(`2026-12-0${day}T03:00:00.000Z`)),
    );
    for (const each of names) {
      stub.objects.set(each, Buffer.from('x'));
      stub.objects.set(`${each}.sha256`, Buffer.from('x'));
    }
    expect(await createS3Target(offsiteConfig()).list()).toEqual(names);
  });

  it('answers denied, not an error, when the bucket refuses a delete', async () => {
    stub.objects.set(name, Buffer.from('x'));
    stub.denyDelete = true;
    expect(await createS3Target(offsiteConfig()).remove(name)).toBe('denied');
    expect(stub.objects.has(name)).toBe(true);
  });

  it('downloads a backup and returns its checksum file', async () => {
    const bytes = Buffer.from('ciphertext');
    stub.objects.set(name, bytes);
    stub.objects.set(
      `${name}.sha256`,
      Buffer.from(`${sha256(bytes)}  ${name}\n`),
    );
    const path = join(root, 'download');
    const sidecar = await createS3Target(offsiteConfig()).download(name, path);
    expect(sidecar).toBe(`${sha256(bytes)}  ${name}\n`);
    expect(readdirSync(root)).toContain('download');
  });

  it('lists which backups have their checksum file', async () => {
    const other = backupName(new Date('2026-12-11T03:00:00.000Z'));
    stub.objects.set(name, Buffer.from('x'));
    stub.objects.set(`${name}.sha256`, Buffer.from('x'));
    stub.objects.set(other, Buffer.from('x'));
    // A checksum file with no backup is not a backup.
    stub.objects.set(
      `${backupName(new Date('2026-12-10T03:00:00.000Z'))}.sha256`,
      Buffer.from('x'),
    );
    const inventory = await createS3Target(offsiteConfig()).inventory();
    expect(inventory.backups).toEqual([other, name]);
    expect([...inventory.checksums]).toEqual([name]);
  });

  it('never follows a redirect with a signed request', async () => {
    const elsewhere = await startS3Stub(BUCKET, CREDENTIALS);
    try {
      stub.redirectTo = `${elsewhere.endpoint}/${BUCKET}/`;
      await expect(
        createS3Target(offsiteConfig()).list(),
      ).rejects.toMatchObject({ status: 'network' });
      expect(elsewhere.requests).toEqual([]);
    } finally {
      await elsewhere.close();
    }
  });

  it('stops a request in flight when the job is stopped', async () => {
    const controller = new AbortController();
    let started = (): void => undefined;
    const inFlight = new Promise<void>(resolve => {
      started = resolve;
    });
    const target = createS3Target(offsiteConfig(), {
      fetchImpl: (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(init.signal?.reason),
          );
          started();
        }),
    });
    const listing = target.list({ signal: controller.signal });
    await inFlight;
    controller.abort();
    await expect(listing).rejects.toMatchObject({ status: 'aborted' });
  });

  it.each([
    ['by its Content-Length', false],
    ['as it streams, with no Content-Length', true],
  ])(
    'refuses a download over its cap, %s, and leaves nothing',
    async (_how, chunked) => {
      stub.chunked = chunked;
      stub.objects.set(name, Buffer.alloc(64, 1));
      const path = join(root, 'download');
      await expect(
        createS3Target(offsiteConfig()).download(name, path, { maxBytes: 32 }),
      ).rejects.toMatchObject({ status: 'too-large' });
      expect(readdirSync(root)).not.toContain('download');
    },
  );

  it('refuses a download whose Content-Length is over its cap without reading it', async () => {
    stub.objects.set(name, Buffer.from('x'));
    // A body that never ends: only the stated length can stop it.
    const target = createS3Target(offsiteConfig(), {
      fetchImpl: async () =>
        new Response(
          // Never enqueues, never closes.
          new ReadableStream({
            pull: () => new Promise<void>(() => undefined),
          }),
          {
            headers: { 'content-length': String(10 ** 12) },
          },
        ),
    });
    await expect(
      target.download(name, join(root, 'download'), { maxBytes: 32 }),
    ).rejects.toMatchObject({ status: 'too-large' });
    expect(readdirSync(root)).not.toContain('download');
  });

  it.each([
    ['by its Content-Length', false],
    ['as it streams', true],
  ])(
    'refuses a .sha256 over 1 KiB, %s, and keeps nothing',
    async (_how, chunked) => {
      stub.chunked = chunked;
      stub.objects.set(name, Buffer.from('ciphertext'));
      stub.objects.set(`${name}.sha256`, Buffer.alloc(2048, 0x61));
      const path = join(root, 'download');
      await expect(
        createS3Target(offsiteConfig()).download(name, path),
      ).rejects.toMatchObject({ status: 'too-large' });
      expect(readdirSync(root)).not.toContain('download');
    },
  );

  it('refuses a .sha256 whose Content-Length is over 1 KiB without reading it', async () => {
    const target = createS3Target(offsiteConfig(), {
      fetchImpl: async url =>
        String(url).split('?')[0].endsWith('.sha256')
          ? new Response(
              // Never enqueues, never closes: only the stated length stops it.
              new ReadableStream({
                pull: () => new Promise<void>(() => undefined),
              }),
              { headers: { 'content-length': '2048' } },
            )
          : new Response('ciphertext'),
    });
    await expect(
      target.download(name, join(root, 'download')),
    ).rejects.toMatchObject({ status: 'too-large' });
    expect(readdirSync(root)).not.toContain('download');
  });

  it('gives up on a slow provider after the request limit', async () => {
    const target = createS3Target(offsiteConfig(), {
      requestTimeoutMs: 50,
      fetchImpl: (_url, init) =>
        new Promise((_resolve, reject) =>
          init?.signal?.addEventListener('abort', () =>
            reject(init.signal?.reason),
          ),
        ),
    });
    await expect(target.list()).rejects.toMatchObject({ status: 'timeout' });
  });
});
