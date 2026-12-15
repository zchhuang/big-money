import type { Currency } from '#financial/models';

import type { Activity, HoldingSnapshot, Security } from './models';
import { roundHalfAwayFromZero } from './valuation';

// Whether a broker's records account for what changed in an account between
// two reads (W5.1). Pure. A record and the change it makes do not always come
// together: a trade can be posted before its shares or cash move, and a
// deposit days after.

/** How far, in calendar days, a record and its change may be apart. */
const LAG_DAYS = 4;
/** More loose records than this are taken a day at a time. */
const MAX_LOOSE = 10;
const SHARE_SCALE = 18;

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

function shiftDays(date: string, days: number) {
  const shifted = new Date(`${date}T00:00:00Z`);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted.toISOString().slice(0, 10);
}

/**
 * What the records that can make up a change seen between `after` and `upTo`
 * come to, by `effect` and `add`. First those dated in between; then every
 * set in which the ones near either end may belong to the step before or the
 * step after. Sums are built on each other, so a busy account costs little.
 */
function* explanations<T>(
  records: readonly Activity[],
  after: string,
  upTo: string,
  {
    none,
    effect,
    add,
  }: { none: T; effect: (record: Activity) => T; add: (a: T, b: T) => T },
): Generator<T> {
  const sum = (some: readonly Activity[]) =>
    some.reduce((total, record) => add(total, effect(record)), none);
  const inside = records.filter(({ date }) => date > after && date <= upTo);
  yield sum(inside);
  // Only the last days can be waiting: an earlier change has been read since.
  const start = shiftDays(after, -LAG_DAYS);
  const waiting = shiftDays(upTo, -LAG_DAYS);
  const end = shiftDays(upTo, LAG_DAYS);
  const isLoose = ({ date }: Activity) =>
    date > after ? date > waiting : date >= start;
  const loose = records.filter(record => record.date <= end && isLoose(record));
  const units = new Map<string, T>();
  for (const record of loose) {
    const unit = loose.length > MAX_LOOSE ? record.date : record.id;
    units.set(unit, add(units.get(unit) ?? none, effect(record)));
  }
  const sums = [sum(inside.filter(record => !isLoose(record)))];
  yield sums[0];
  for (const unit of units.values()) {
    for (const known of [...sums]) {
      const next = add(known, unit);
      sums.push(next);
      yield next;
    }
  }
}

function isCash(security: Security | undefined) {
  return security?.type === 'cash' || security?.isCashEquivalent === true;
}
function magnitude(value: bigint) {
  return value < 0n ? -value : value;
}

/** The shares held of a security, negative for a short, at `SHARE_SCALE`. */
function sharesHeld(snapshot: HoldingSnapshot, securityId: string) {
  let held = 0n;
  for (const { securityId: id, quantity, side } of snapshot.positions) {
    if (id !== securityId) continue;
    const units =
      BigInt(quantity.units) * 10n ** BigInt(SHARE_SCALE - quantity.scale);
    held += side === 'short' ? -units : units;
  }
  return held;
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
 * The change in the shares held, less `explained`, is no more than rounding:
 * a thousandth of the position.
 */
function isRounding(before: bigint, now: bigint, explained = 0n) {
  const larger =
    magnitude(before) > magnitude(now) ? magnitude(before) : magnitude(now);
  return magnitude(now - before - explained) * 1000n <= larger;
}

function dayOf(timestamp: string) {
  return new Date(timestamp).toISOString().slice(0, 10);
}

/**
 * Whether the security's share count is the same in both reads, or the
 * records say why it is not. A split the broker has not posted is neither.
 */
export function explainsShares(
  before: HoldingSnapshot,
  now: HoldingSnapshot,
  security: Pick<Security, 'id' | 'type'>,
  activity: readonly Activity[],
): boolean {
  const from = sharesHeld(before, security.id);
  const to = sharesHeld(now, security.id);
  if (isRounding(from, to)) return true;
  const records = activity.filter(
    record => record.securityId === security.id && sharesMoved(record) !== 0n,
  );
  for (const moved of explanations(
    records,
    dayOf(before.observedAt),
    dayOf(now.observedAt),
    { none: 0n, effect: sharesMoved, add: (a, b) => a + b },
  )) {
    if (
      isRounding(from, to, moved) ||
      // Holdings count an option's shares, and records can count contracts.
      (security.type === 'derivative' && isRounding(from, to, moved * 100n))
    ) {
      return true;
    }
  }
  return false;
}

/** What changed in an account between two reads, for its records to explain. */
export type HoldingsChange = {
  /** In minor units; null when the broker does not list the account's cash. */
  cash: bigint | null;
  /** The securities, cash aside, whose share count changed. */
  securities: ReadonlySet<string>;
};
export function holdingsChange(
  before: { snapshot: HoldingSnapshot; cash: bigint | null },
  now: { snapshot: HoldingSnapshot; cash: bigint | null },
  securities: ReadonlyMap<string, Security>,
): HoldingsChange {
  const changed = new Set<string>();
  // A relink gives every security a new ID, so only cash can be compared.
  if (
    before.snapshot.source.provider === now.snapshot.source.provider &&
    before.snapshot.source.connectionId === now.snapshot.source.connectionId
  ) {
    for (const { securityId } of [
      ...before.snapshot.positions,
      ...now.snapshot.positions,
    ]) {
      if (isCash(securities.get(securityId))) continue;
      if (
        !isRounding(
          sharesHeld(before.snapshot, securityId),
          sharesHeld(now.snapshot, securityId),
        )
      ) {
        changed.add(securityId);
      }
    }
  }
  return {
    cash:
      before.cash === null || now.cash === null ? null : now.cash - before.cash,
    securities: changed,
  };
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

/**
 * What a record did to the account's cash, in minor units. Null in another
 * currency. Shares moved in or out, or bought with a contribution that no
 * cash line reports, leave it as it was; so does a trade of the sweep fund,
 * which is cash itself.
 */
function cashMoved(
  record: Activity,
  securities: ReadonlyMap<string, Security>,
  currency: Currency,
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

type Effect = {
  /** In minor units; null when one cannot be read. */
  cash: bigint | null;
  /** Money put in or taken out; null when one record does not say. */
  added: bigint | null;
  fees: bigint;
  /** One bit for each changed security a trade or transfer names. */
  named: bigint;
};
function plus(a: bigint | null, b: bigint | null) {
  return a === null || b === null ? null : a + b;
}

/**
 * The money added by the records that account for the change: each security
 * whose count changed is named by a trade or a transfer, and cash moved by
 * their sum, give or take one unit of the currency and the fees reported
 * beside it. Null when no set of records does, when two sets disagree, or
 * when one cannot be told apart (`moneyMoved` gives null).
 */
export function addedByRecords(
  records: readonly Activity[],
  { after, upTo }: { after: string; upTo: string },
  change: HoldingsChange,
  securities: ReadonlyMap<string, Security>,
  currency: Currency,
  moneyMoved: (record: Activity) => bigint | null,
): bigint | null {
  const changed = [...change.securities];
  const bits = new Map(changed.map((id, index) => [id, 1n << BigInt(index)]));
  const all = (1n << BigInt(changed.length)) - 1n;
  const unit = 10n ** BigInt(currency.scale);
  function effect(record: Activity): Effect {
    const { type, fees, securityId } = record;
    const isOfShares =
      type === 'buy' ||
      type === 'sell' ||
      type === 'transfer' ||
      isInternalTransfer(record);
    return {
      cash: cashMoved(record, securities, currency),
      added: moneyMoved(record),
      fees:
        fees?.code === currency.code
          ? magnitude(
              roundHalfAwayFromZero(
                BigInt(fees.minor),
                fees.scale,
                currency.scale,
              ),
            )
          : 0n,
      named: (isOfShares && securityId && bits.get(securityId)) || 0n,
    };
  }
  const accountsForChange = ({ cash, fees, named }: Effect) =>
    named === all &&
    (change.cash === null ||
      (cash !== null && magnitude(change.cash - cash) <= unit + fees));
  let found: bigint | null = null;
  let isDatedWithin = true;
  for (const total of explanations(records, after, upTo, {
    none: { cash: 0n, added: 0n, fees: 0n, named: 0n },
    effect,
    add: (a: Effect, b: Effect): Effect => ({
      cash: plus(a.cash, b.cash),
      added: plus(a.added, b.added),
      fees: a.fees + b.fees,
      named: a.named | b.named,
    }),
  })) {
    if (accountsForChange(total)) {
      if (isDatedWithin || total.added === null) return total.added;
      if (found !== null && found !== total.added) return null;
      found = total.added;
    }
    isDatedWithin = false;
  }
  return found;
}
