import type { Source } from './models';

// Deterministic representation makes source retries independent of JSON key order.
export function stable(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'number' && !Number.isFinite(value)) {
      throw new Error('invalid-financial-json');
    }
    const result = JSON.stringify(value);
    if (result === undefined) throw new Error('invalid-financial-json');
    return result;
  }
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  if (
    Object.getPrototypeOf(value) !== Object.prototype &&
    Object.getPrototypeOf(value) !== null
  ) {
    throw new Error('invalid-financial-json');
  }
  return (
    '{' +
    Object.entries(value)
      .filter(([, entry]) => entry !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, entry]) => JSON.stringify(key) + ':' + stable(entry))
      .join(',') +
    '}'
  );
}
export function identifier(value: string) {
  if (typeof value !== 'string' || !value.trim() || value.length > 500) {
    throw new Error('invalid-financial-identifier');
  }
}
export function validateSource(source: Source) {
  identifier(source.provider);
  identifier(source.connectionId);
}
export function isCalendarDate(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}
export function validateVersion(version: number) {
  if (!Number.isSafeInteger(version) || version < 0) {
    throw new Error('invalid-financial-version');
  }
}
export function validateTimestamp(value: string) {
  if (
    !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) ||
    Number.isNaN(Date.parse(value))
  ) {
    throw new Error('invalid-financial-timestamp');
  }
}
