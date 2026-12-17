// One log line for every request to Plaid: which, how it went, and Plaid's own
// codes. Never its messages, which can name a bank, nor anything sent or
// received. The request ID is random and is what Plaid's support asks for.
import { PLAID_CALLS } from '#logging/events';
import { log } from '#logging/logger';

import type { PlaidClient } from './client';

const CALLS = new Set<unknown>(PLAID_CALLS);

function read(value: unknown, ...path: string[]): unknown {
  return path.reduce<unknown>(
    (at, name) =>
      typeof at === 'object' && at !== null ? Reflect.get(at, name) : undefined,
    value,
  );
}
function text(value: unknown) {
  return typeof value === 'string' ? value : undefined;
}

/** What a failed call may say about itself. */
export function describePlaidError(error: unknown) {
  const status = read(error, 'response', 'status');
  const code = text(read(error, 'code'));
  return {
    status: typeof status === 'number' ? status : undefined,
    error_type: text(read(error, 'response', 'data', 'error_type')),
    error_code: text(read(error, 'response', 'data', 'error_code')),
    request_id: text(read(error, 'response', 'data', 'request_id')),
    // With an answer from Plaid, its own code says more than the client's.
    errno: status === undefined ? code : undefined,
  };
}

export function logPlaidCalls<T extends PlaidClient>(client: T): T {
  return new Proxy(client, {
    get(target, name) {
      const method: unknown = Reflect.get(target, name);
      if (typeof method !== 'function' || !CALLS.has(name)) return method;
      const call = name as (typeof PLAID_CALLS)[number];
      return async (...args: unknown[]) => {
        const start = performance.now();
        const ms = () => Math.round(performance.now() - start);
        try {
          const result: unknown = await method.apply(target, args);
          log.info('plaid.call', {
            call,
            outcome: 'ok',
            ms: ms(),
            request_id: text(read(result, 'data', 'request_id')),
          });
          return result;
        } catch (error) {
          if (read(error, 'code') === 'ERR_CANCELED') {
            log.info('plaid.call', { call, outcome: 'stopped', ms: ms() });
          } else {
            log.warn('plaid.call', {
              call,
              outcome: 'failed',
              ms: ms(),
              ...describePlaidError(error),
            });
          }
          throw error;
        }
      };
    },
  });
}
