// The kinds of value a log line may hold. Each one accepts a closed set or a
// narrow shape and turns anything else into "?", so a name, an amount or a
// provider's sentence cannot reach the log through a field, even by mistake.

/** `null` from `render` means the value is not one this field accepts. */
export type Field<T> = {
  render: (value: unknown) => string | null;
  /** Only for types; never set. */
  accepts?: T;
};

function matching<T extends string = string>(pattern: RegExp): Field<T> {
  return {
    render: value =>
      typeof value === 'string' && pattern.test(value) ? value : null,
  };
}

export function oneOf<const T extends string>(...values: T[]): Field<T> {
  const known = new Set<unknown>(values);
  return { render: value => (known.has(value) ? String(value) : null) };
}

/** How many, how long, how big. Never an amount of money. */
export const count: Field<number> = {
  render: value =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
      ? String(value)
      : null,
};

export const flag: Field<boolean> = {
  render: value => (typeof value === 'boolean' ? String(value) : null),
};

/** `a:1,b:2`, for names from a closed set. */
export function counts<const T extends string>(
  ...names: T[]
): Field<Partial<Record<T, number>>> {
  const name = oneOf(...names);
  return pairs(name, count);
}

/** `a:why,b:why`, both from closed sets. */
export function reasons<const T extends string, const R extends string>(
  names: T[],
  why: R[],
): Field<Partial<Record<T, R>>> {
  return pairs(oneOf(...names), oneOf(...why));
}

function pairs<T extends string, V>(
  name: Field<T>,
  item: Field<V>,
): Field<Partial<Record<T, V>>> {
  return {
    render: value => {
      if (typeof value !== 'object' || value === null) return null;
      const parts = Object.entries(value).map(
        ([key, entry]) =>
          `${name.render(key) ?? '?'}:${item.render(entry) ?? '?'}`,
      );
      return parts.length > 0 ? parts.join(',') : 'none';
    },
  };
}

/** Eight characters that stand for one request, job, connection or round. */
export const shortId = matching(/^[0-9a-f]{8}$/);

// How our own refusals begin. A new first word is logged as "?" until it is
// added here.
const REASON_STARTS = [
  'account',
  'address',
  'alert',
  'alerts',
  'already',
  'amount',
  'backups',
  'bark',
  'budget',
  'channel',
  'claim',
  'currency',
  'email',
  'file',
  'financial',
  'inference',
  'internal',
  'invalid',
  'investment',
  'invite',
  'jobs',
  'key',
  'local',
  'market',
  'no',
  'not',
  'plaid',
  'profile',
  'read',
  'secrets',
  'token',
  'too',
  'unknown',
  'unsupported',
  'user',
];
/**
 * Our own reason codes: words joined by hyphens, such as `plaid-link-pending`.
 * Text with a space, a capital or a digit is not one.
 */
export const reason = matching(
  new RegExp(
    `^(?:forbidden|unauthorized|(?:${REASON_STARTS.join('|')})(?:-[a-z]{1,20}){1,7})$`,
  ),
);

/** A code in capitals, as Plaid and our jobs write them: `ITEM_LOGIN_REQUIRED`. */
export const upperCode = matching(/^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/);

/** A job's error code: `TIMED_OUT`, `backup.no-directory`, `backup.ENOSPC`. */
export const jobCode = matching(
  /^(?:[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*|backup\.[A-Za-z0-9-]{1,40})$/,
);

/** What the system or SQLite calls a failure: `ENOSPC`, `SQLITE_BUSY`. */
export const systemCode = matching(
  /^(?:E[A-Z0-9]{2,20}|(?:ERR|SQLITE|UND_ERR)(?:_[A-Z0-9]+)+)$/,
);

/** Plaid's own ID for one call: random letters and digits, for its support. */
export const plaidRequestId = matching(/^[A-Za-z0-9]{15,40}$/);

/** A file of ours and a line in it. */
export const codePlace = matching(/^[\w.-]{1,60}\.[cm]?[jt]s:\d{1,7}$/);

export const version = matching(
  /^v?\d{1,4}(?:\.\d{1,5}){0,3}(?:-[a-z0-9.]{1,20})?$/,
);

/** A migration's file name, which is ours. */
export const migrationName = matching(/^\d{1,16}-[a-z0-9-]{1,80}\.js$/);

/**
 * A model as its maker names it, such as `qwen3:8b`; no spaces. The one value
 * here that a person typed: it comes from Settings, never from a record.
 */
export const modelName = matching(/^[A-Za-z0-9][\w.:/-]{0,79}$/);

/** A route as we wrote it, with `:id` where the ID goes. */
export const routePattern = matching(/^(?:\/(?::?[a-zA-Z_-]{1,40}|\*))+$/);
