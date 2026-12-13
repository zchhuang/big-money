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

/** Why a request to the bucket failed: an HTTP status, or `network`/`timeout`. */
export class OffsiteError extends Error {
  readonly status: number | 'network' | 'timeout';
  constructor(operation: string, status: number | 'network' | 'timeout') {
    super(`Off-site ${operation} failed (${status})`);
    this.name = 'OffsiteError';
    this.status = status;
  }
}

/** The outcome of deleting one backup off-site. */
export type OffsiteRemoval = 'removed' | 'denied';

export type OffsiteTarget = {
  /** Uploads a sealed backup and its `.sha256`, the backup first. */
  putFile(name: string, path: string, sha256: string): Promise<void>;
  /** Backup names in the bucket, oldest first. Other keys are ignored. */
  list(): Promise<string[]>;
  /**
   * Deletes a backup and its checksum file. A key without delete permission,
   * or a bucket whose object lock still holds the backup, answers `denied`.
   */
  remove(name: string): Promise<OffsiteRemoval>;
  /** Downloads a backup to `path`, and returns its `.sha256` file's text. */
  download(name: string, path: string): Promise<string>;
};

export type S3TargetOptions = {
  /** Each request's limit; a slow provider fails the attempt, then it retries. */
  requestTimeoutMs?: number;
  /** The `fetch` requests go through; tests pass a counting one. */
  fetchImpl?: typeof fetch;
};

/** An hour for one request: a large backup on a slow uplink. */
export const OFFSITE_REQUEST_TIMEOUT_MS = 60 * 60_000;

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
    }: {
      headers?: Record<string, string>;
      body?: () => RequestInit['body'];
      payloadSha256?: string;
    } = {},
  ): Promise<Response> {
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
    let response: Response;
    try {
      response = await fetchImpl(signed.url, {
        method,
        headers: signed.headers,
        ...(body ? { body: body(), duplex: 'half' } : {}),
        signal: AbortSignal.timeout(requestTimeoutMs),
      } as RequestInit);
    } catch (error) {
      throw new OffsiteError(
        operation,
        error instanceof Error && error.name === 'TimeoutError'
          ? 'timeout'
          : 'network',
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

  async function putText(key: string, text: string) {
    const bytes = Buffer.from(text);
    const response = await send('upload', 'PUT', url(key), {
      headers: {
        'content-length': String(bytes.length),
        'content-type': 'text/plain',
      },
      body: () => bytes,
      payloadSha256: createHash('sha256').update(bytes).digest('hex'),
    });
    await expectOk('upload', response);
  }

  return {
    async putFile(name, path, sha256) {
      checkName(name);
      const { size } = await stat(path);
      const response = await send('upload', 'PUT', url(name), {
        headers: {
          'content-length': String(size),
          'content-type': 'application/octet-stream',
        },
        body: () => Readable.toWeb(createReadStream(path)) as ReadableStream,
        payloadSha256: sha256,
      });
      await expectOk('upload', response);
      // sha256sum's format, as in BACKUP_DIR.
      await putText(`${name}.sha256`, `${sha256}  ${name}\n`);
    },

    async list() {
      const names = new Set<string>();
      let token: string | null = null;
      do {
        const response = await send(
          'list',
          'GET',
          url('', {
            'list-type': '2',
            ...(token ? { 'continuation-token': token } : {}),
          }),
        );
        await expectOk('list', response);
        const xml = await response.text();
        for (const match of xml.matchAll(/<Key>([^<]*)<\/Key>/g)) {
          const key = decodeXml(match[1]);
          if (BACKUP_NAME_PATTERN.test(key)) names.add(key);
        }
        token = /<IsTruncated>true<\/IsTruncated>/.test(xml)
          ? decodeXml(
              /<NextContinuationToken>([^<]*)<\/NextContinuationToken>/.exec(
                xml,
              )?.[1] ?? '',
            ) || null
          : null;
      } while (token);
      return [...names].sort();
    },

    async remove(name) {
      checkName(name);
      // The checksum file first: a backup without one still restores (the
      // check is age's own), and a lone checksum file would be clutter.
      for (const key of [`${name}.sha256`, name]) {
        const response = await send('delete', 'DELETE', url(key));
        if (response.status === 403) {
          await response.body?.cancel();
          return 'denied';
        }
        await expectOk('delete', response);
      }
      return 'removed';
    },

    async download(name, path) {
      checkName(name);
      const response = await send('download', 'GET', url(name));
      if (response.status === 404) {
        await response.body?.cancel();
        throw new OffsiteError('download', 404);
      }
      await expectOk('download', response);
      if (!response.body) throw new OffsiteError('download', 'network');
      try {
        await pipeline(
          Readable.fromWeb(response.body as WebReadableStream),
          createWriteStream(path, { mode: 0o600 }),
        );
      } catch {
        await rm(path, { force: true });
        throw new OffsiteError('download', 'network');
      }
      const sidecar = await send('download', 'GET', url(`${name}.sha256`));
      await expectOk('download', sidecar);
      return sidecar.text();
    },
  };
}
