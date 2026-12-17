// The server's log: one line an event, with the fields events.ts lists and
// nothing else. Lines go to standard output, which run.sh sends to
// ~/BigMoney/server.log (docs/big-money/LOGS.md).
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash, randomBytes } from 'node:crypto';

import * as winston from 'winston';

import { EVENTS } from './events';
import type { EventName, FieldsOf } from './events';
import { shortId } from './fields';
import type { Field } from './fields';

export type Level = 'info' | 'warn' | 'error';

/** What ties lines together: the request, the job, the bank connection. */
export type LogContext = { req?: string; job?: string; conn?: string };

const context = new AsyncLocalStorage<LogContext>();

/** Adds to the context of every line logged inside `operation`. */
export function withLogContext<T>(add: LogContext, operation: () => T): T {
  return context.run({ ...context.getStore(), ...add }, operation);
}

export function newLogId() {
  return randomBytes(4).toString('hex');
}

/** A short stand-in for an ID that is not to be logged itself. */
export function logIdOf(id: string) {
  return createHash('sha256').update(id).digest('hex').slice(0, 8);
}

const console = new winston.transports.Console({
  silent: process.env.NODE_ENV === 'test',
});
export const sink = winston.createLogger({
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.printf(
      ({ timestamp, level, message }) =>
        `${String(timestamp)} ${level} ${String(message)}`,
    ),
  ),
  transports: [console],
});

const FIELDS = new Map<string, Record<string, Field<unknown>>>(
  Object.entries(EVENTS),
);

export function formatEvent(event: string, fields: object, ids: LogContext) {
  const known = FIELDS.get(event);
  if (!known) return 'unknown-event';
  const parts = [event];
  for (const [name, field] of Object.entries(known)) {
    const value: unknown = Reflect.get(fields, name);
    if (value === undefined || value === null) continue;
    parts.push(`${name}=${field.render(value) ?? '?'}`);
  }
  for (const name of ['conn', 'job', 'req'] as const) {
    const id = ids[name];
    if (id !== undefined) parts.push(`${name}=${shortId.render(id) ?? '?'}`);
  }
  return parts.join(' ');
}

function write<E extends EventName>(
  level: Level,
  event: E,
  fields: FieldsOf<E>,
) {
  try {
    sink.log(level, formatEvent(event, fields, context.getStore() ?? {}));
  } catch {
    // Logging never breaks what it is about.
  }
}

export const log = {
  info: <E extends EventName>(event: E, fields: FieldsOf<E>) =>
    write('info', event, fields),
  warn: <E extends EventName>(event: E, fields: FieldsOf<E>) =>
    write('warn', event, fields),
  error: <E extends EventName>(event: E, fields: FieldsOf<E>) =>
    write('error', event, fields),
};
