// An unexpected error, as a line may tell it: its class, its system code and
// where in our code it was thrown. Never its message, which can quote a
// request, a record or a provider.
import { basename } from 'node:path';

import createDebug from 'debug';

import type { FieldsOf } from './events';
import { log } from './logger';

const debugSensitive = createDebug('actual-sensitive:server');

function fieldOf(error: unknown, name: string): unknown {
  return typeof error === 'object' && error !== null
    ? Reflect.get(error, name)
    : undefined;
}

/** The first frame in our own code, such as `service.ts:120`. */
function placeOf(error: Error): string | undefined {
  // The message comes first in a stack and can hold anything, frames too.
  const head = `${error.name}: ${error.message}`;
  const stack = error.stack ?? '';
  const start = stack.indexOf(error.message);
  const frames = stack
    .slice(stack.startsWith(head) ? head.length : start + error.message.length)
    .split('\n')
    .filter(line => /^\s+at /.test(line));
  const own = frames.find(
    line => !line.includes('node_modules') && !line.includes('node:'),
  );
  const place = /([^\s()]+):(\d+):\d+\)?$/.exec(own ?? '');
  return place ? `${basename(place[1]).split('?')[0]}:${place[2]}` : undefined;
}

export function describeError(error: unknown) {
  const code = fieldOf(error, 'code');
  return {
    error: (error instanceof Error
      ? error.name
      : 'Error') as FieldsOf<'server.error'>['error'],
    at: error instanceof Error ? placeOf(error) : undefined,
    errno: typeof code === 'string' ? code : undefined,
  };
}

/** Logs an error nothing expected. The whole of it goes to DEBUG only. */
export function logUnexpected(
  where: NonNullable<FieldsOf<'server.error'>['where']>,
  error: unknown,
  { fatal }: { fatal?: boolean } = {},
) {
  debugSensitive('Unexpected error (%s): %O', where, error);
  log.error('server.error', { where, fatal, ...describeError(error) });
}
