import type {
  PortfolioBasisGap,
  PortfolioDayChangeGap,
  PortfolioHoldings,
  PortfolioMoney,
  PortfolioPrice,
  PortfolioQuantity,
} from '@actual-app/core/types/models';

import { applyOrder } from '#components/reorder/savedOrder';

// The holdings table's rows, from the server's positions (W5.1): filtered,
// then one security's positions joined into a row, then added up. Every
// amount is exact, in the currency's minor units. Pure.

export type PortfolioPosition = PortfolioHoldings['positions'][number];

/** What the parts add up to, and how many of them are not known. */
export type Sum = {
  /** Null when no part is known: unknown, never zero. */
  value: bigint | null;
  missing: number;
};

export type HoldingKind =
  | 'etf'
  | 'fund'
  | 'stock'
  | 'bond'
  | 'option'
  | 'crypto'
  | 'other'
  | 'cash';

/** In the order groups are shown. */
export const HOLDING_KINDS: readonly HoldingKind[] = [
  'etf',
  'fund',
  'stock',
  'bond',
  'option',
  'crypto',
  'other',
  'cash',
];

/** Where the parts' cost comes from, when the broker sends none (W5.3). */
export type CostFrom = {
  /** Parts whose cost was calculated from the account's trades. */
  derived: number;
  /**
   * The parts whose cost is known for some shares only: what those shares
   * cost, and how many they are (null across several securities). Null with
   * none. `cost` leaves these parts out.
   */
  partial: {
    cost: bigint;
    quantity: PortfolioQuantity | null;
    parts: number;
  } | null;
  /** Why the first part without a whole cost has none. */
  gap: PortfolioBasisGap | null;
};

export type Figures = {
  value: Sum;
  cost: Sum;
  costFrom: CostFrom;
  gain: Sum;
  /** What the parts whose gain is known cost: what it is a percentage of. */
  gainBase: bigint;
  day: Sum;
  /** The value at the close before, of the parts whose day change is known. */
  dayBase: bigint;
  /** Parts whose price is from before the latest day: not priced yet. */
  waiting: number;
  /** Parts whose price moved by the size of a split: no day change. */
  splitSuspects: number;
  /** Parts new to the server: no close is kept from before their price. */
  firsts: number;
  /** Parts whose change for the day covers more than one trading day. */
  span: Span;
  /** Parts held short: their gain is never known. */
  shorts: number;
  /** Those of them that `cost` leaves out. */
  costShorts: number;
  later: Later;
};

/**
 * The parts whose change is for a day after the latest one (crypto trades at
 * weekends). `day` leaves them out: two days are never added up.
 */
export type Later = {
  count: number;
  /** The day they are for; null with none, or when they are for several. */
  on: string | null;
  /** Their change, and their value before it; null without one day. */
  value: bigint | null;
  base: bigint;
};

/**
 * The parts whose change is for the latest day but from an older close, when
 * no close was kept for the trading day before. `day` leaves them out: a
 * change over several days is not the day's.
 */
export type Span = {
  count: number;
  /** The close they are from; null with none, or when they differ. */
  since: string | null;
  /** Their change, and their value before it; null without one `since`. */
  value: bigint | null;
  base: bigint;
};

export type HoldingRow = Figures & {
  key: string;
  /** The holding in a dragged order: the same in every account. */
  orderKey: string;
  holdingId: string;
  kind: HoldingKind;
  ticker: string | null;
  name: string | null;
  isShort: boolean;
  /** Null for cash. */
  quantity: PortfolioQuantity | null;
  /** Null for cash, with no price, or when its brokers' prices differ. */
  price: PortfolioPrice | null;
  /** The oldest of its prices' trading days. */
  pricedOn: string | null;
  /** Null when part of it is unknown. */
  averageCost: PortfolioPrice | null;
  /** Why the day change of its first part with none is not known. */
  dayGap: PortfolioDayChangeGap | null;
  accountIds: string[];
};

export type Grouping = 'combined' | 'account' | 'kind';
export type HoldingFilter = {
  search: string;
  accountId: string | null;
  kind: HoldingKind | null;
  /** What the cash row is called on screen, to find it by. */
  cashLabel?: string;
};

export function kindOf({ isCash, type }: PortfolioPosition): HoldingKind {
  if (isCash) return 'cash';
  switch (type) {
    case 'etf':
      return 'etf';
    case 'mutual fund':
      return 'fund';
    case 'equity':
      return 'stock';
    case 'fixed income':
      return 'bond';
    case 'derivative':
      return 'option';
    case 'cryptocurrency':
      return 'crypto';
    default:
      return 'other';
  }
}

export function addUp(values: ReadonlyArray<bigint | null>): Sum {
  const known = values.filter(value => value !== null);
  return {
    value: known.length === 0 ? null : known.reduce((a, b) => a + b, 0n),
    missing: values.length - known.length,
  };
}

function minorOf(money: PortfolioMoney | null) {
  return money === null ? null : BigInt(money.minor);
}

const NONE_LATER: Later = { count: 0, on: null, value: null, base: 0n };
const NONE_SPAN: Span = { count: 0, since: null, value: null, base: 0n };
function addSpan(a: Span, b: Span): Span {
  if (a.count === 0) return b;
  if (b.count === 0) return a;
  const count = a.count + b.count;
  return a.since === null || a.since !== b.since
    ? { ...NONE_SPAN, count }
    : {
        count,
        since: a.since,
        value: (a.value ?? 0n) + (b.value ?? 0n),
        base: a.base + b.base,
      };
}
function addLater(a: Later, b: Later): Later {
  if (a.count === 0) return b;
  if (b.count === 0) return a;
  const count = a.count + b.count;
  return a.on === null || a.on !== b.on
    ? { ...NONE_LATER, count }
    : {
        count,
        on: a.on,
        value: (a.value ?? 0n) + (b.value ?? 0n),
        base: a.base + b.base,
      };
}

/**
 * The latest day a holding has a price for: the day the day change is for.
 * Crypto is priced at weekends too, so it counts only when nothing else is
 * held.
 */
export function latestPriceDay(
  positions: readonly PortfolioPosition[],
): string | null {
  const daysOf = (list: readonly PortfolioPosition[]) =>
    list.flatMap(position => {
      const { pricedOn, isCash } = position;
      return pricedOn === null || isCash ? [] : [pricedOn];
    });
  const usual = daysOf(positions.filter(entry => kindOf(entry) !== 'crypto'));
  const days = usual.length > 0 ? usual : daysOf(positions);
  return days.length === 0 ? null : days.reduce((a, b) => (a > b ? a : b));
}

const NONE_FROM: CostFrom = { derived: 0, partial: null, gap: null };
function addCostFrom(a: CostFrom, b: CostFrom): CostFrom {
  const partial =
    a.partial && b.partial
      ? {
          cost: a.partial.cost + b.partial.cost,
          // Shares of different securities do not add up.
          quantity: null,
          parts: a.partial.parts + b.partial.parts,
        }
      : (a.partial ?? b.partial);
  return { derived: a.derived + b.derived, partial, gap: a.gap ?? b.gap };
}
function costFromOf(position: PortfolioPosition): CostFrom {
  const { basis } = position;
  switch (basis?.source) {
    case 'derived':
      return { ...NONE_FROM, derived: 1 };
    case 'partial':
      return {
        derived: 0,
        partial: {
          cost: BigInt(basis.cost.minor),
          quantity: basis.quantity,
          parts: 1,
        },
        gap: basis.gap,
      };
    case 'unknown':
      return { ...NONE_FROM, gap: basis.gap };
    default:
      return NONE_FROM;
  }
}
/** The parts' cost sources together; quantities only of one security. */
export function costFromAll(positions: readonly PortfolioPosition[]): CostFrom {
  const parts = positions.map(costFromOf);
  const holdings = new Set(
    positions
      .filter(({ basis }) => basis?.source === 'partial')
      .map(({ holdingId }) => holdingId),
  );
  const joined = parts.reduce(addCostFrom, NONE_FROM);
  return joined.partial && holdings.size === 1
    ? {
        ...joined,
        partial: {
          ...joined.partial,
          quantity: addQuantities(
            positions.flatMap(({ basis }) =>
              basis?.source === 'partial' ? [basis.quantity] : [],
            ),
          ),
        },
      }
    : joined.partial
      ? { ...joined, partial: { ...joined.partial, quantity: null } }
      : joined;
}

function figuresOf(
  positions: readonly PortfolioPosition[],
  day: string | null,
  currency: { code: string; scale: number },
): Figures {
  // Cash has no cost, gain or day change: it is not a missing one.
  const invested = positions.filter(({ isCash }) => !isCash);
  const isToday = ({ dayChange }: PortfolioPosition) =>
    dayChange !== null && dayChange.on === day;
  const isCurrent = (entry: PortfolioPosition) =>
    isToday(entry) && entry.dayChange?.sessions === 1;
  return {
    value: addUp(positions.map(({ value }) => minorOf(value))),
    cost: addUp(
      invested.map(({ costBasis }) =>
        costBasis?.code === currency.code && costBasis.scale === currency.scale
          ? minorOf(costBasis)
          : null,
      ),
    ),
    costFrom: costFromAll(invested),
    gainBase: invested.reduce(
      (sum, { value, unrealizedGain }) =>
        value && unrealizedGain
          ? sum + BigInt(value.minor) - BigInt(unrealizedGain.minor)
          : sum,
      0n,
    ),
    gain: addUp(invested.map(({ unrealizedGain }) => minorOf(unrealizedGain))),
    day: addUp(
      invested.map(entry =>
        isCurrent(entry) ? minorOf(entry.dayChange?.amount ?? null) : null,
      ),
    ),
    dayBase: invested
      .filter(isCurrent)
      .reduce(
        (sum, { dayChange }) =>
          sum + BigInt(dayChange?.previousValue.minor ?? '0'),
        0n,
      ),
    waiting: invested.filter(
      entry =>
        !isCurrent(entry) &&
        !entry.isSplitSuspected &&
        entry.pricedOn !== null &&
        day !== null &&
        entry.pricedOn < day,
    ).length,
    splitSuspects: invested.filter(entry => entry.isSplitSuspected).length,
    firsts: invested.filter(
      ({ dayChangeGap }) => dayChangeGap?.reason === 'first-close',
    ).length,
    span: invested
      .filter(entry => isToday(entry) && !isCurrent(entry))
      .reduce(
        (sum, { dayChange }) =>
          addSpan(sum, {
            count: 1,
            since: dayChange?.since ?? null,
            value: BigInt(dayChange?.amount.minor ?? '0'),
            base: BigInt(dayChange?.previousValue.minor ?? '0'),
          }),
        NONE_SPAN,
      ),
    shorts: invested.filter(({ side }) => side === 'short').length,
    costShorts: 0,
    later: invested.reduce(
      (sum, { dayChange }) =>
        dayChange === null || day === null || dayChange.on <= day
          ? sum
          : addLater(sum, {
              count: 1,
              on: dayChange.on,
              value: BigInt(dayChange.amount.minor),
              base: BigInt(dayChange.previousValue.minor),
            }),
      NONE_LATER,
    ),
  };
}

/** Shares added up, exactly. */
export function addQuantities(
  quantities: readonly PortfolioQuantity[],
): PortfolioQuantity {
  const scale = Math.max(...quantities.map(entry => entry.scale));
  const units = quantities.reduce(
    (sum, entry) =>
      sum + BigInt(entry.units) * 10n ** BigInt(scale - entry.scale),
    0n,
  );
  return { units: units.toString(), scale };
}

const MAX_EXTRA_DECIMALS = 16;

/**
 * Cost for each share: to the cent from one whole unit of the currency up,
 * and below that to the four digits that count, so a coin worth a thousandth
 * of a cent never costs "0.00".
 */
export function averageOf(
  cost: Sum,
  quantity: PortfolioQuantity,
  { code, scale }: { code: string; scale: number },
): PortfolioPrice | null {
  const units = BigInt(quantity.units);
  if (cost.value === null || cost.missing > 0 || units === 0n) return null;
  const half = units / 2n;
  const averageAt = (extra: number) => {
    const scaled = (cost.value ?? 0n) * 10n ** BigInt(quantity.scale + extra);
    return (scaled + (scaled < 0n ? -half : half)) / units;
  };
  const size = (value: bigint) => (value < 0n ? -value : value);
  let extra = 0;
  let average = averageAt(extra);
  if (cost.value !== 0n && size(average) < 10n ** BigInt(scale)) {
    while (size(average) < 1000n && extra < MAX_EXTRA_DECIMALS) {
      extra++;
      average = averageAt(extra);
    }
    // 0.5000 is 0.50, and 0.00001200 is 0.000012.
    while (extra > 0 && average % 10n === 0n) {
      extra--;
      average /= 10n;
    }
  }
  return { code, scale: scale + extra, units: average.toString() };
}

function orderKeyOf({ isCash, holdingId, side }: PortfolioPosition) {
  return isCash ? 'cash' : `${holdingId}:${side}`;
}

function joinPositions(
  key: string,
  positions: readonly PortfolioPosition[],
  day: string | null,
  currency: { code: string; scale: number },
): HoldingRow {
  const [first] = positions;
  const kind = kindOf(first);
  const figures = figuresOf(positions, day, currency);
  const isCash = kind === 'cash';
  const quantity = isCash
    ? null
    : addQuantities(positions.map(entry => entry.quantity));
  const samePrice = positions.every(
    ({ price }) =>
      price !== null &&
      price.units === first.price?.units &&
      price.scale === first.price.scale &&
      price.code === first.price.code,
  );
  const priced = positions.flatMap(({ pricedOn }) => pricedOn ?? []);
  return {
    ...figures,
    key,
    orderKey: orderKeyOf(first),
    holdingId: first.holdingId,
    kind,
    ticker: isCash ? null : first.ticker,
    name: isCash
      ? [...new Set(positions.flatMap(({ name }) => name ?? []))].join(', ')
      : first.name,
    isShort: first.side === 'short',
    quantity,
    price: !isCash && samePrice ? first.price : null,
    pricedOn:
      isCash || priced.length === 0
        ? null
        : priced.reduce((a, b) => (a < b ? a : b)),
    averageCost: quantity && averageOf(figures.cost, quantity, currency),
    dayGap:
      positions.find(({ dayChangeGap }) => dayChangeGap !== null)
        ?.dayChangeGap ?? null,
    accountIds: [...new Set(positions.map(({ accountId }) => accountId))],
  };
}

/**
 * The rows for what passes the filter: one per security, or one per security
 * and account when grouped by account. A short position stays apart from a
 * long one. All cash is one row.
 */
export function holdingRows(
  positions: readonly PortfolioPosition[],
  { search, accountId, kind, cashLabel = 'Cash' }: HoldingFilter,
  grouping: Grouping,
  day: string | null,
  currency: { code: string; scale: number },
): HoldingRow[] {
  const groups = new Map<string, PortfolioPosition[]>();
  for (const position of positions) {
    if (accountId !== null && position.accountId !== accountId) continue;
    if (kind !== null && kindOf(position) !== kind) continue;
    const key = [
      orderKeyOf(position),
      ...(grouping === 'account' ? [position.accountId] : []),
    ].join(':');
    groups.set(key, [...(groups.get(key) ?? []), position]);
  }
  const wanted = search.trim().toLowerCase();
  return [...groups]
    .filter(([, members]) =>
      members.some(({ ticker, name, isCash }) =>
        `${isCash ? cashLabel : ''} ${ticker ?? ''} ${name ?? ''}`
          .toLowerCase()
          .includes(wanted),
      ),
    )
    .map(([key, members]) => joinPositions(key, members, day, currency));
}

/**
 * Rows added up, for the table's last line and each group's first. What a
 * short brought in is not money put in: beside long ones, its cost is left
 * out and counted as missing.
 */
export function totalOf(rows: readonly HoldingRow[]): Figures {
  const shorts = rows.reduce((sum, row) => sum + row.shorts, 0);
  const isMixed = new Set(rows.map(({ isShort }) => isShort)).size > 1;
  const total = (key: 'value' | 'cost' | 'gain' | 'day'): Sum => {
    const parts = rows.map(row =>
      key === 'cost' && row.isShort && isMixed
        ? { value: null, missing: row.shorts }
        : row[key],
    );
    return {
      value: addUp(
        parts.flatMap(({ value }) => (value === null ? [] : [value])),
      ).value,
      missing: parts.reduce((sum, { missing }) => sum + missing, 0),
    };
  };
  return {
    value: total('value'),
    cost: total('cost'),
    costFrom: rows.reduce(
      (sum, { costFrom }) => addCostFrom(sum, costFrom),
      NONE_FROM,
    ),
    gain: total('gain'),
    gainBase: rows.reduce((sum, { gainBase }) => sum + gainBase, 0n),
    day: total('day'),
    dayBase: rows.reduce((sum, { dayBase }) => sum + dayBase, 0n),
    waiting: rows.reduce((sum, { waiting }) => sum + waiting, 0),
    splitSuspects: rows.reduce((sum, row) => sum + row.splitSuspects, 0),
    firsts: rows.reduce((sum, row) => sum + row.firsts, 0),
    span: rows.reduce((sum, { span }) => addSpan(sum, span), NONE_SPAN),
    shorts,
    costShorts: isMixed ? shorts : 0,
    later: rows.reduce((sum, { later }) => addLater(sum, later), NONE_LATER),
  };
}

/**
 * The day change to show for a holding: the latest day's or, when all of it
 * was priced later, that day's. Its price's own day stands beside it. When
 * all of it is from an older close, the change since then, with `since`.
 */
export function shownDay({ day, dayBase, later, span }: Figures): {
  sum: Sum;
  base: bigint;
  since: string | null;
} {
  if (
    day.value === null &&
    later.value !== null &&
    later.count === day.missing
  ) {
    return {
      sum: { value: later.value, missing: 0 },
      base: later.base,
      since: null,
    };
  }
  if (day.value === null && span.value !== null && span.count === day.missing) {
    return {
      sum: { value: span.value, missing: 0 },
      base: span.base,
      since: span.since,
    };
  }
  return { sum: day, base: dayBase, since: null };
}

/** `part` as a percentage of `whole`; null when there is no whole. */
export function percentOf(
  part: bigint | null,
  whole: bigint | null,
): number | null {
  if (part === null || whole === null || whole === 0n) return null;
  return (Number(part) / Math.abs(Number(whole))) * 100;
}

export const SORT_KEYS = [
  // The order the rows were dragged into.
  'custom',
  'name',
  'quantity',
  'price',
  'day',
  'dayPercent',
  'move',
  'value',
  'averageCost',
  'cost',
  'gain',
  'gainPercent',
] as const;
export type SortKey = (typeof SORT_KEYS)[number];
export type Sort = { key: SortKey; isDescending: boolean };

function decimal(value: { units: string; scale: number } | null) {
  return value === null ? null : Number(value.units) / 10 ** value.scale;
}

function sortValue(
  row: HoldingRow,
  key: Exclude<SortKey, 'custom'>,
): number | string | null {
  switch (key) {
    case 'name':
      return (row.ticker ?? row.name ?? '').toLowerCase();
    case 'quantity':
      return decimal(row.quantity);
    case 'price':
      return decimal(row.price);
    // A change over several days is not the day's move: it sorts with the
    // unknown ones.
    case 'day': {
      const { sum, since } = shownDay(row);
      return sum.value === null || since !== null ? null : Number(sum.value);
    }
    case 'dayPercent': {
      const { sum, base, since } = shownDay(row);
      return since !== null ? null : percentOf(sum.value, base);
    }
    case 'move': {
      const { sum, base, since } = shownDay(row);
      const percent = since !== null ? null : percentOf(sum.value, base);
      return percent === null ? null : Math.abs(percent);
    }
    case 'averageCost':
      return decimal(row.averageCost);
    case 'gainPercent':
      return percentOf(row.gain.value, row.gainBase);
    default: {
      const { value } = row[key];
      return value === null ? null : Number(value);
    }
  }
}

/**
 * Sorted, with what is not known last either way. In the dragged `order`, a
 * holding it does not name yet comes after, the largest first.
 */
export function sortRows(
  rows: readonly HoldingRow[],
  { key, isDescending }: Sort,
  order: readonly string[] = [],
): HoldingRow[] {
  if (key === 'custom') {
    return applyOrder(
      sortRows(rows, { key: 'value', isDescending: true }),
      row => row.orderKey,
      order,
    );
  }
  return [...rows].sort((a, b) => {
    const left = sortValue(a, key);
    const right = sortValue(b, key);
    if (left === null || right === null) {
      return left === right ? 0 : left === null ? 1 : -1;
    }
    const order =
      typeof left === 'string' && typeof right === 'string'
        ? left.localeCompare(right)
        : Number(left) - Number(right);
    return isDescending ? -order : order;
  });
}

export type RowGroup = { id: string; rows: HoldingRow[]; total: Figures };

/** The rows under their account or kind; one nameless group when combined. */
export function groupRows(
  rows: readonly HoldingRow[],
  grouping: Grouping,
  accountIds: readonly string[],
  kinds: readonly HoldingKind[] = HOLDING_KINDS,
): RowGroup[] {
  const ids: readonly string[] =
    grouping === 'combined'
      ? ['all']
      : grouping === 'kind'
        ? kinds
        : accountIds;
  return ids.flatMap(id => {
    const members = rows.filter(row =>
      grouping === 'combined'
        ? true
        : grouping === 'kind'
          ? row.kind === id
          : row.accountIds[0] === id,
    );
    return members.length === 0
      ? []
      : [{ id, rows: members, total: totalOf(members) }];
  });
}
