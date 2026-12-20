// One GET to a market-data provider, turned into JSON or a MarketDataFailure.
// The response body of a failure is never read into an error, a log line or
// storage: a provider's sentence can quote the request, and with it the key.
import { MarketDataFailure } from '#market-data/models';

export type Fetch = typeof globalThis.fetch;

const TIMEOUT_MS = 20_000;
/** When a provider says "too many" but not for how long. */
const DEFAULT_RETRY_AFTER_MS = 60 * 60_000;

export function retryAfterMs(header: string | null): number {
  if (!header) return DEFAULT_RETRY_AFTER_MS;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.ceil(seconds * 1000);
  }
  const at = Date.parse(header);
  return Number.isFinite(at)
    ? Math.max(0, at - Date.now())
    : DEFAULT_RETRY_AFTER_MS;
}

export async function getJson(
  fetch: Fetch,
  url: URL,
  headers: Record<string, string>,
  signal?: AbortSignal,
): Promise<unknown> {
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json', ...headers },
      // A redirect could take the key somewhere else.
      redirect: 'error',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  } catch {
    if (signal?.aborted) throw new MarketDataFailure('ABORTED');
    throw new MarketDataFailure('UNAVAILABLE');
  }
  const { status } = response;
  if (status === 429) {
    await response.body?.cancel();
    throw new MarketDataFailure('RATE_LIMITED', {
      status,
      retryAfterMs: retryAfterMs(response.headers.get('retry-after')),
    });
  }
  if (status === 401 || status === 403) {
    await response.body?.cancel();
    throw new MarketDataFailure('KEY_REFUSED', { status });
  }
  if (status === 404) {
    await response.body?.cancel();
    throw new MarketDataFailure('NOT_FOUND', { status });
  }
  if (status !== 200) {
    await response.body?.cancel();
    throw new MarketDataFailure(status >= 500 ? 'UNAVAILABLE' : 'MALFORMED', {
      status,
    });
  }
  try {
    return await response.json();
  } catch {
    throw new MarketDataFailure('MALFORMED', { status });
  }
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function text(value: unknown, max = 200): string | null {
  return typeof value === 'string' && value.trim() !== ''
    ? value.trim().slice(0, max)
    : null;
}
