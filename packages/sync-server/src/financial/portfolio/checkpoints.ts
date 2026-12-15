import type { Currency } from '#financial/models';

import type { Activity, HoldingSnapshot, Security } from './models';
import { roundHalfAwayFromZero, valueSnapshot } from './valuation';

// Whether a broker's records account for what changed in an account between
// two reads (W5.1). Pure. Every record dated after the first read and up to
// the second counts, once, for both its shares and its cash. When they do not
// add up, something is not posted or not settled, and nothing is worked out
// from those two reads.

const SHARE_SCALE = 18;
/** Share counts this close, as a part of the position, are the same. */
const SHARE_ROUNDING = 100_000n;
/** Holdings count an option's shares, and records can count contracts. */
const CONTRACT_SIZE = 100n;

const INTERNAL_TRANSFERS = new Set([
  'assignment',
  'exercise',
  'expire',
  'merger',
  'spin off',
  'split',
  'stock distribution',
  'trade',
]);
/** A record that only changes what is held, such as a split. */
export function isInternalTransfer({ subtype }: Pick<Activity, 'subtype'>) {
  return subtype !== null && INTERNAL_TRANSFERS.has(subtype);
}

/** What the records and the reads are matched by. */
export type Books = {
  securities: ReadonlyMap<string, Security>;
  /** One ID for a security at every connection, so a relink keeps it. */
  holdingIds: ReadonlyMap<string, string>;
  currency: Currency;
  /** Whether the broker lists this account's cash at all. */
  hasCash: boolean;
};
/** What one read holds: shares by holding, a short's negative, and cash. */
export type Held = {
  shares: ReadonlyMap<string, bigint>;
  /** In minor units; null when its value is not known. */
  cash: bigint | null;
};

function isCash(security: Security | undefined) {
  return security?.type === 'cash' || security?.isCashEquivalent === true;
}
function magnitude(value: bigint) {
  return value < 0n ? -value : value;
}

/** Whether any of these snapshots lists cash: a source may leave out zero. */
export function listsCash(
  snapshots: readonly HoldingSnapshot[],
  securities: ReadonlyMap<string, Security>,
) {
  return snapshots.some(({ positions }) =>
    positions.some(({ securityId }) => isCash(securities.get(securityId))),
  );
}

export function heldIn(
  { positions }: Pick<HoldingSnapshot, 'positions'>,
  { securities, holdingIds, currency }: Books,
): Held {
  const shares = new Map<string, bigint>();
  const cash = positions.filter(entry =>
    isCash(securities.get(entry.securityId)),
  );
  for (const { securityId, quantity, side } of positions) {
    if (isCash(securities.get(securityId))) continue;
    const id = holdingIds.get(securityId) ?? securityId;
    const units =
      BigInt(quantity.units) * 10n ** BigInt(SHARE_SCALE - quantity.scale);
    shares.set(
      id,
      (shares.get(id) ?? 0n) + (side === 'short' ? -units : units),
    );
  }
  const valued = valueSnapshot(cash, securities, currency);
  return {
    shares,
    cash:
      valued.unknownValues > 0 || valued.total === null
        ? null
        : BigInt(valued.total.minor),
  };
}

/** The shares a record moved, negative for those that left. */
function sharesMoved({ type, quantity }: Activity) {
  const units =
    BigInt(quantity.units) * 10n ** BigInt(SHARE_SCALE - quantity.scale);
  if (type === 'buy') return magnitude(units);
  if (type === 'sell') return -magnitude(units);
  return type === 'transfer' ? units : 0n;
}

/**
 * What a record did to the account's cash, in minor units. Null in another
 * currency. Shares moved in or out, or bought with a contribution that no
 * cash line reports, leave it as it was; so does a trade of the sweep fund,
 * which is cash itself.
 */
function cashMoved(
  record: Activity,
  { securities, currency }: Books,
): bigint | null {
  const { type, subtype, amount, securityId } = record;
  if (amount.minor === '0') return 0n;
  const ofShares = securityId !== null && !isCash(securities.get(securityId));
  const isTrade = type === 'buy' || type === 'sell';
  if (isTrade && securityId !== null && !ofShares) return 0n;
  if (isTrade && (subtype === 'contribution' || subtype === 'distribution')) {
    return 0n;
  }
  if (type === 'transfer' && ofShares && !isInternalTransfer(record)) return 0n;
  if (amount.code !== currency.code) return null;
  const paid = roundHalfAwayFromZero(
    BigInt(amount.minor),
    amount.scale,
    currency.scale,
  );
  if (type === 'buy') return -magnitude(paid);
  return type === 'sell' ? magnitude(paid) : paid;
}

/** Whether a share count went from one to the other by `moved`. */
export function isSameCount(from: bigint, to: bigint, moved = 0n) {
  const larger =
    magnitude(from) > magnitude(to) ? magnitude(from) : magnitude(to);
  return magnitude(to - from - moved) * SHARE_ROUNDING <= larger;
}

/**
 * Whether `records`, all of those dated between two reads, add up to what
 * changed: every holding's shares, and the cash to the cent.
 * A broker's amount may leave out the fees it reports beside it. An account
 * whose cash is not listed adds up only when its records spent all that came
 * in: cash nobody shows would read as a loss.
 */
export function addsUp(
  before: Held,
  now: Held,
  records: readonly Activity[],
  books: Books,
): boolean {
  const { securities, holdingIds, currency, hasCash } = books;
  const moved = new Map<string, bigint>();
  const contracts = new Set<string>();
  let cash = 0n;
  let fees = 0n;
  for (const record of records) {
    const { securityId } = record;
    const paid = cashMoved(record, books);
    if (paid === null) return false;
    cash += paid;
    if (record.fees?.code === currency.code) {
      fees += magnitude(
        roundHalfAwayFromZero(
          BigInt(record.fees.minor),
          record.fees.scale,
          currency.scale,
        ),
      );
    }
    const security = securityId ? securities.get(securityId) : undefined;
    if (!securityId || isCash(security)) continue;
    const id = holdingIds.get(securityId) ?? securityId;
    moved.set(id, (moved.get(id) ?? 0n) + sharesMoved(record));
    if (security?.type === 'derivative') contracts.add(id);
  }

  const ids = new Set([
    ...before.shares.keys(),
    ...now.shares.keys(),
    ...moved.keys(),
  ]);
  for (const id of ids) {
    const from = before.shares.get(id) ?? 0n;
    const to = now.shares.get(id) ?? 0n;
    const count = moved.get(id) ?? 0n;
    if (
      !isSameCount(from, to, count) &&
      !(contracts.has(id) && isSameCount(from, to, count * CONTRACT_SIZE))
    ) {
      return false;
    }
  }

  if (before.cash === null || now.cash === null) return false;
  const left = hasCash ? now.cash - before.cash - cash : -cash;
  // Records with digits past the cent were each rounded.
  const finer = records.filter(({ amount }) => amount.scale > currency.scale);
  const rounding = BigInt(finer.length);
  return magnitude(left) <= rounding || magnitude(left + fees) <= rounding;
}
