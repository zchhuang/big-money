import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import type { IncomingMessage, Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { AwsV4Signer } from 'aws4fetch';

// An S3-compatible bucket in this process, for tests (W8.2 M3): the four
// calls the off-site target makes, path-style. It checks each request's
// signature against the key it was given and a PUT's body against its
// signed hash, as a real bucket does, so a test cannot pass with a request
// a provider would refuse.

export type S3Stub = {
  endpoint: string;
  /** Objects by key. Tests read and change them. */
  objects: Map<string, Buffer>;
  /** Answer DELETE with 403, like a key without delete or an object lock. */
  denyDelete: boolean;
  /** Answer every request with this status instead. */
  failWith: number | null;
  /** Answer requests for these keys with this status instead. */
  failKeys: Map<string, number>;
  /** Answer every request with a redirect to this URL. */
  redirectTo: string | null;
  /** Send object bodies without a Content-Length (chunked). */
  chunked: boolean;
  /** Refuse a PUT without Content-MD5 (400), as S3 does with object lock. */
  requireContentMd5: boolean;
  /** Answer every PUT, and only PUTs, with this status. */
  failPutWith: number | null;
  /** Keys per list page, to exercise continuation. */
  pageSize: number;
  /** Requests seen, as `METHOD key`. */
  requests: string[];
  close(): Promise<void>;
};

function readBody(request: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => resolve(Buffer.concat(chunks)));
    request.on('error', reject);
  });
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

async function signatureMatches(
  request: IncomingMessage,
  url: URL,
  credentials: { accessKeyId: string; secretAccessKey: string; region: string },
): Promise<boolean> {
  const authorization = request.headers.authorization ?? '';
  const signedHeaders = /SignedHeaders=([^,]+)/.exec(authorization)?.[1];
  const date = request.headers['x-amz-date'];
  if (!signedHeaders || typeof date !== 'string') return false;
  const headers: Record<string, string> = {};
  for (const name of signedHeaders.split(';')) {
    if (name === 'host' || name === 'x-amz-date') continue;
    const value = request.headers[name];
    if (typeof value === 'string') headers[name] = value;
  }
  const expected = await new AwsV4Signer({
    method: request.method,
    url: url.href,
    headers,
    service: 's3',
    datetime: date,
    ...credentials,
  }).sign();
  return expected.headers.get('authorization') === authorization;
}

export async function startS3Stub(
  bucket: string,
  credentials: { accessKeyId: string; secretAccessKey: string; region: string },
): Promise<S3Stub> {
  const stub: Omit<S3Stub, 'endpoint' | 'close'> = {
    objects: new Map(),
    denyDelete: false,
    failWith: null,
    failKeys: new Map(),
    redirectTo: null,
    chunked: false,
    requireContentMd5: false,
    failPutWith: null,
    pageSize: 1000,
    requests: [],
  };
  const server: Server = createServer((request, response) => {
    void (async () => {
      const url = new URL(request.url ?? '/', `http://${request.headers.host}`);
      const [, bucketName = '', ...rest] = url.pathname.split('/');
      const key = rest.map(decodeURIComponent).join('/');
      stub.requests.push(`${request.method} ${key}`);
      const body = await readBody(request);
      if (stub.redirectTo) {
        response.writeHead(307, { location: stub.redirectTo }).end();
        return;
      }
      const failWith =
        stub.failWith ??
        stub.failKeys.get(key) ??
        (request.method === 'PUT' ? stub.failPutWith : null);
      if (failWith) {
        response.writeHead(failWith).end();
        return;
      }
      if (
        decodeURIComponent(bucketName) !== bucket ||
        !(await signatureMatches(request, url, credentials))
      ) {
        response.writeHead(403).end('<Error><Code>AccessDenied</Code></Error>');
        return;
      }
      if (request.method === 'PUT') {
        const signedHash = request.headers['x-amz-content-sha256'];
        const actual = createHash('sha256').update(body).digest('hex');
        if (signedHash !== actual) {
          response
            .writeHead(400)
            .end('<Error><Code>XAmzContentSHA256Mismatch</Code></Error>');
          return;
        }
        const contentMd5 = request.headers['content-md5'];
        if (
          (stub.requireContentMd5 && !contentMd5) ||
          (contentMd5 !== undefined &&
            contentMd5 !== createHash('md5').update(body).digest('base64'))
        ) {
          response
            .writeHead(400)
            .end('<Error><Code>InvalidRequest</Code></Error>');
          return;
        }
        stub.objects.set(key, body);
        response.writeHead(200).end();
      } else if (request.method === 'GET' && key === '') {
        const keys = [...stub.objects.keys()].sort();
        const after = url.searchParams.get('continuation-token');
        const start = after ? keys.indexOf(after) + 1 : 0;
        const page = keys.slice(start, start + stub.pageSize);
        const truncated = start + stub.pageSize < keys.length;
        response
          .writeHead(200, { 'content-type': 'application/xml' })
          .end(
            `<?xml version="1.0"?><ListBucketResult>${page
              .map(k => `<Contents><Key>${escapeXml(k)}</Key></Contents>`)
              .join('')}<IsTruncated>${truncated}</IsTruncated>${
              truncated
                ? `<NextContinuationToken>${escapeXml(page.at(-1) ?? '')}</NextContinuationToken>`
                : ''
            }</ListBucketResult>`,
          );
      } else if (request.method === 'GET') {
        const object = stub.objects.get(key);
        if (!object) {
          response.writeHead(404).end();
        } else if (stub.chunked) {
          response.writeHead(200);
          response.write(object);
          response.end();
        } else {
          response.writeHead(200).end(object);
        }
      } else if (request.method === 'DELETE') {
        if (stub.denyDelete) {
          response
            .writeHead(403)
            .end('<Error><Code>AccessDenied</Code></Error>');
          return;
        }
        stub.objects.delete(key);
        response.writeHead(204).end();
      } else {
        response.writeHead(405).end();
      }
    })();
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return Object.assign(stub, {
    endpoint: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close(error => (error ? reject(error) : resolve())),
      ),
  });
}
