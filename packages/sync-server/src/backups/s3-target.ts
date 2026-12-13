import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { rm, stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';

import { AwsV4Signer } from 'aws4fetch';

import { BACKUP_NAME_PATTERN } from './models';
import type { OffsiteConfig } from './offsite-config';

// The off-site copy in an S3-compatible bucket (W8.2 M3): Backblaze B2,
// Cloudflare R2, or any S3 API. Path-style URLs (`<endpoint>/<bucket>/<key>`),
// which all of them accept. Only our backups and their checksum files, at
// the bucket's top level; anything else in the bucket is never touched.
//
// Errors carry an S3 status or our own code, never the endpoint's response
// text, a URL with a signature, or the key.

/**
 * Why a request to the bucket failed: an HTTP status, `network`, `timeout`,
 * `too-large` (over the single-upload limit, or a download over its cap) or
 * `aborted` (the job stopped).
 */
export type OffsiteStatus =
  | number
  | 'network'
  | 'timeout'
  | 'too-large'
  | 'aborted';

export class OffsiteError extends Error {
  readonly status: OffsiteStatus;
  constructor(operation: string, status: OffsiteStatus) {
    super(`Off-site ${operation} failed (${status})`);
    this.name = 'OffsiteError';
    this.status = status;
  }
}

/** The outcome of deleting one backup off-site. */
export type OffsiteRemoval = 'removed' | 'denied';

/** What the bucket holds of ours: backups, and those with a checksum file. */
export type OffsiteInventory = {
  /** Backup names, oldest first. */
  backups: string[];
  /** Backup names whose `.sha256` is in the bucket. */
  checksums: Set<string>;
};

/** Options every request takes. */
export type OffsiteRequest = {
  /** The job's signal: shutdown or the job's limit aborts the request. */
  signal?: AbortSignal;
};

export type OffsiteTarget = {
  /** The largest backup one upload may carry. */
  readonly maxUploadBytes: number;
  /**
   * Uploads a sealed backup. Larger than `maxUploadBytes` is refused before
   * any request (`too-large`).
   */
  putBackup(
    name: string,
    path: string,
    sha256: string,
    options?: OffsiteRequest,
  ): Promise<void>;
  /** Uploads a backup's `.sha256`, in sha256sum's format as in BACKUP_DIR. */
  putChecksum(
    name: string,
    sha256: string,
    options?: OffsiteRequest,
  ): Promise<void>;
  /** Uploads a backup, then its `.sha256`. */
  putFile(
    name: string,
    path: string,
    sha256: string,
    options?: OffsiteRequest,
  ): Promise<void>;
  /** Backup names in the bucket, oldest first. Other keys are ignored. */
  list(options?: OffsiteRequest): Promise<string[]>;
  inventory(options?: OffsiteRequest): Promise<OffsiteInventory>;
  /**
   * Deletes a backup and its checksum file. A key without delete permission,
   * or a bucket whose object lock refuses it, answers `denied`.
   *
   * A versioned bucket (B2 always is; S3 and R2 when versioning or object
   * lock is on) deletes only the current version: the backup leaves the
   * listing, but older versions keep their bytes, and their cost, until the
   * bucket's lifecycle rule removes them. BACKUP.md says which rule to set.
   */
  remove(name: string, options?: OffsiteRequest): Promise<OffsiteRemoval>;
  /**
   * Downloads a backup to `path`, and returns its `.sha256` file's text, or
   * null when the bucket has none (as restore treats a missing one beside a
   * backup in BACKUP_DIR). A body over `maxBytes`, by its Content-Length or
   * as it streams, is refused (`too-large`) and nothing is left at `path`.
   */
  download(
    name: string,
    path: string,
    options?: OffsiteRequest & { maxBytes?: number },
  ): Promise<string | null>;
};

export type S3TargetOptions = {
  /** Each request's limit; a slow provider fails the attempt, then it retries. */
  requestTimeoutMs?: number;
  /** The `fetch` requests go through; tests pass a counting one. */
  fetchImpl?: typeof fetch;
  /** The single-upload limit; tests lower it. */
  maxUploadBytes?: number;
};

/** An hour for one request: a large backup on a slow uplink. */
export const OFFSITE_REQUEST_TIMEOUT_MS = 60 * 60_000;

/**
 * S3's limit for one PUT, 5 GiB. Backups go up in one request, so a larger
 * one is refused here, with its own code, rather than by the provider. A
 * provider's own limit may be a little lower (R2's is just under it); its
 * refusal is then recorded for that file in the same way.
 */
export const OFFSITE_MAX_UPLOAD_BYTES = 5 * 1024 ** 3;

/** Nothing larger than one upload can be a backup this server put there. */
export const OFFSITE_MAX_DOWNLOAD_BYTES = OFFSITE_MAX_UPLOAD_BYTES;

/** A `.sha256` is one line; anything longer is not ours. */
export const OFFSITE_MAX_CHECKSUM_BYTES = 1024;

async function md5Base64(path: string): Promise<string> {
  const hash = createHash('md5');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('base64');
}

/** A small text body, refused past `maxBytes` by its length or as it streams. */
async function readSmallText(
  operation: string,
  response: Response,
  maxBytes: number,
): Promise<string> {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel();
    throw new OffsiteError(operation, 'too-large');
  }
  if (!response.body) return '';
  const chunks: Buffer[] = [];
  let received = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.length;
    if (received > maxBytes) {
      await reader.cancel();
      throw new OffsiteError(operation, 'too-large');
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks).toString('utf8');
}

const EMPTY_SHA256 =
  'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

function decodeXml(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function checkName(name: string) {
  if (!BACKUP_NAME_PATTERN.test(name)) throw new Error('invalid backup name');
}

export function createS3Target(
  config: OffsiteConfig,
  {
    requestTimeoutMs = OFFSITE_REQUEST_TIMEOUT_MS,
    fetchImpl = fetch,
    maxUploadBytes = OFFSITE_MAX_UPLOAD_BYTES,
  }: S3TargetOptions = {},
): OffsiteTarget {
  const base = config.endpoint.href.replace(/\/+$/, '');

  function url(key: string, query: Record<string, string> = {}) {
    const result = new URL(
      `${base}/${encodeURIComponent(config.bucket)}/${key
        .split('/')
        .map(encodeURIComponent)
        .join('/')}`,
    );
    for (const [name, value] of Object.entries(query)) {
      result.searchParams.set(name, value);
    }
    return result;
  }

  async function send(
    operation: string,
    method: string,
    target: URL,
    {
      headers = {},
      body,
      payloadSha256 = EMPTY_SHA256,
      signal,
    }: {
      headers?: Record<string, string>;
      body?: () => RequestInit['body'];
      payloadSha256?: string;
      signal?: AbortSignal | undefined;
    } = {},
  ): Promise<Response> {
    if (signal?.aborted) throw new OffsiteError(operation, 'aborted');
    // The payload hash is signed, so the bucket refuses a body that changed
    // on the way. The body itself is streamed, never held in memory.
    const signed = await new AwsV4Signer({
      method,
      url: target.href,
      headers: { ...headers, 'x-amz-content-sha256': payloadSha256 },
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
      service: 's3',
      region: config.region,
    }).sign();
    // The request's own limit, and the job's signal: shutdown or the job's
    // limit stops the request at once, so a retry never overlaps it.
    const timeout = AbortSignal.timeout(requestTimeoutMs);
    let response: Response;
    try {
      response = await fetchImpl(signed.url, {
        method,
        headers: signed.headers,
        ...(body ? { body: body(), duplex: 'half' } : {}),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        // A redirect would carry the signed request somewhere else: refuse.
        redirect: 'error',
      } as RequestInit);
    } catch {
      throw new OffsiteError(
        operation,
        signal?.aborted ? 'aborted' : timeout.aborted ? 'timeout' : 'network',
      );
    }
    return response;
  }

  async function expectOk(operation: string, response: Response) {
    if (response.ok) return;
    // Drain the body without reading it into an error: it may echo request
    // details back.
    await response.body?.cancel();
    throw new OffsiteError(operation, response.status);
  }

  async function putText(key: string, text: string, signal?: AbortSignal) {
    const bytes = Buffer.from(text);
    const response = await send('upload', 'PUT', url(key), {
      headers: {
        'content-length': String(bytes.length),
        'content-md5': createHash('md5').update(bytes).digest('base64'),
        'content-type': 'text/plain',
      },
      body: () => bytes,
      payloadSha256: createHash('sha256').update(bytes).digest('hex'),
      signal,
    });
    await expectOk('upload', response);
  }

  async function inventory({
    signal,
  }: OffsiteRequest = {}): Promise<OffsiteInventory> {
    const names = new Set<string>();
    const checksumKeys = new Set<string>();
    let token: string | null = null;
    do {
      const response = await send(
        'list',
        'GET',
        url('', {
          'list-type': '2',
          ...(token ? { 'continuation-token': token } : {}),
        }),
        { signal },
      );
      await expectOk('list', response);
      const xml = await response.text();
      for (const match of xml.matchAll(/<Key>([^<]*)<\/Key>/g)) {
        const key = decodeXml(match[1]);
        if (BACKUP_NAME_PATTERN.test(key)) {
          names.add(key);
        } else if (
          key.endsWith('.sha256') &&
          BACKUP_NAME_PATTERN.test(key.slice(0, -'.sha256'.length))
        ) {
          checksumKeys.add(key.slice(0, -'.sha256'.length));
        }
      }
      token = /<IsTruncated>true<\/IsTruncated>/.test(xml)
        ? decodeXml(
            /<NextContinuationToken>([^<]*)<\/NextContinuationToken>/.exec(
              xml,
            )?.[1] ?? '',
          ) || null
        : null;
    } while (token);
    return {
      backups: [...names].sort(),
      checksums: new Set([...checksumKeys].filter(name => names.has(name))),
    };
  }

  async function putBackup(
    name: string,
    path: string,
    sha256: string,
    { signal }: OffsiteRequest = {},
  ) {
    checkName(name);
    const { size } = await stat(path);
    if (size > maxUploadBytes) throw new OffsiteError('upload', 'too-large');
    // Content-MD5 as well as the signed SHA-256: a bucket with object lock
    // (S3) refuses a PUT without one, and every S3-compatible provider
    // checks it. One more read of the file, before the upload.
    const contentMd5 = await md5Base64(path);
    const response = await send('upload', 'PUT', url(name), {
      headers: {
        'content-length': String(size),
        'content-md5': contentMd5,
        'content-type': 'application/octet-stream',
      },
      body: () => Readable.toWeb(createReadStream(path)) as ReadableStream,
      payloadSha256: sha256,
      signal,
    });
    await expectOk('upload', response);
  }

  async function putChecksum(
    name: string,
    sha256: string,
    { signal }: OffsiteRequest = {},
  ) {
    checkName(name);
    // sha256sum's format, as in BACKUP_DIR.
    await putText(`${name}.sha256`, `${sha256}  ${name}\n`, signal);
  }

  return {
    maxUploadBytes,
    putBackup,
    putChecksum,
    async putFile(name, path, sha256, options) {
      await putBackup(name, path, sha256, options);
      await putChecksum(name, sha256, options);
    },

    inventory,

    async list(options) {
      return (await inventory(options)).backups;
    },

    async remove(name, { signal } = {}) {
      checkName(name);
      // The checksum file first: a backup without one still restores (the
      // check is age's own), and a lone checksum file would be clutter.
      for (const key of [`${name}.sha256`, name]) {
        const response = await send('delete', 'DELETE', url(key), { signal });
        if (response.status === 403) {
          await response.body?.cancel();
          return 'denied';
        }
        await expectOk('delete', response);
      }
      return 'removed';
    },

    async download(
      name,
      path,
      { signal, maxBytes = OFFSITE_MAX_DOWNLOAD_BYTES } = {},
    ) {
      checkName(name);
      const response = await send('download', 'GET', url(name), { signal });
      if (response.status === 404) {
        await response.body?.cancel();
        throw new OffsiteError('download', 404);
      }
      await expectOk('download', response);
      if (!response.body) throw new OffsiteError('download', 'network');
      const declared = Number(response.headers.get('content-length'));
      if (Number.isFinite(declared) && declared > maxBytes) {
        await response.body.cancel();
        throw new OffsiteError('download', 'too-large');
      }
      // Counted as it streams too: a Content-Length can be missing or wrong.
      let received = 0;
      let tooLarge = false;
      try {
        await pipeline(
          Readable.fromWeb(response.body as WebReadableStream),
          async function* (source: AsyncIterable<Buffer>) {
            for await (const chunk of source) {
              received += chunk.length;
              if (received > maxBytes) {
                tooLarge = true;
                throw new Error('too large');
              }
              yield chunk;
            }
          },
          createWriteStream(path, { mode: 0o600 }),
        );
      } catch {
        await rm(path, { force: true });
        throw new OffsiteError(
          'download',
          tooLarge ? 'too-large' : signal?.aborted ? 'aborted' : 'network',
        );
      }
      const sidecar = await send('download', 'GET', url(`${name}.sha256`), {
        signal,
      });
      if (sidecar.status === 404) {
        await sidecar.body?.cancel();
        return null;
      }
      try {
        await expectOk('download', sidecar);
        return await readSmallText(
          'download',
          sidecar,
          OFFSITE_MAX_CHECKSUM_BYTES,
        );
      } catch (error) {
        await rm(path, { force: true });
        throw error;
      }
    },
  };
}
