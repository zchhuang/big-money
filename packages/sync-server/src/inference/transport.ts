// One POST to a provider, bounded in time and size. Redirects are never
// followed, and whatever the provider or the network says stays here: callers
// get a status and parsed JSON, or the name of what went wrong.
import { fetch } from 'undici';
import type { Dispatcher, Response } from 'undici';

import { BlockedAddressError } from '#util/ssrf';

import type { ProviderRequest } from './models';

export const MAX_REPLY_BYTES = 256 * 1024;

export type TransportResult =
  /** `body` is undefined when the reply was not JSON. */
  | { kind: 'reply'; status: number; body: unknown }
  | {
      kind:
        | 'redirected'
        | 'timeout'
        | 'unreachable'
        | 'address-not-local'
        | 'too-large';
    };

export async function postJson(
  request: ProviderRequest,
  options: { timeoutMs: number; dispatcher?: Dispatcher },
): Promise<TransportResult> {
  try {
    const response = await fetch(request.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...request.headers },
      body: JSON.stringify(request.body),
      redirect: 'manual',
      signal: AbortSignal.timeout(options.timeoutMs),
      dispatcher: options.dispatcher,
    });
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel();
      return { kind: 'redirected' };
    }
    const text = await readBounded(response);
    // A failed request is judged by its status, however long its page is.
    if (text === null && response.ok) return { kind: 'too-large' };
    return { kind: 'reply', status: response.status, body: parse(text) };
  } catch (error) {
    // The error can quote the request or the address: only its kind leaves.
    if (!(error instanceof Error)) return { kind: 'unreachable' };
    if (error.name === 'TimeoutError') return { kind: 'timeout' };
    return {
      kind:
        'cause' in error && error.cause instanceof BlockedAddressError
          ? 'address-not-local'
          : 'unreachable',
    };
  }
}

/** The body as text, or null once it passes the limit. */
async function readBounded(response: Response): Promise<string | null> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks).toString('utf8');
    size += value.byteLength;
    if (size > MAX_REPLY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
}

function parse(text: string | null): unknown {
  if (text === null) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
