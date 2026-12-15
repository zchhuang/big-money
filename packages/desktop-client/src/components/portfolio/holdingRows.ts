import type {
  PortfolioHoldings,
  PortfolioMoney,
  PortfolioPrice,
  PortfolioQuantity,
} from '@actual-app/core/types/models';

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

export type Figures = {
  value: Sum;
  cost: Sum;
  gain: Sum;
  day: Sum;
  /** The value at the close before, of the parts whose day change is known. */
  dayBase: bigint;
  /** Parts whose price is from before the latest day: not priced yet. */
  waiting: number;
};

export type HoldingRow = Figures & {
  key: string;
  holdingId: string;
  kind: HoldingKind;
  ticker: string | null;
  name: string | null;
  isShort: boolean;
  /** Null for cash. */
  quantity: PortfolioQuantity | null;
  /** Null for cash, with no price, or when its brokers' prices differ. */
  price: PortfolioPrice | null;
  /** The oldest of its prices' days. */
  priceAsOf: string | null;
  /** Null when part of it is unknown. */
  averageCost: PortfolioPrice | null;
  accountIds: string[];
};

export type Grouping = 'combined' | 'account' | 'kind';
export type HoldingFilter = {
  search: string;
  accountId: string | null;
  kind: HoldingKind | null;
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
      const day = position.priceAsOf ?? position.dayChange?.on ?? null;
      return day === null || position.isCash ? [] : [day];
    });
  const usual = daysOf(positions.filter(entry => kindOf(entry) !== 'crypto'));
  const days = usual.length > 0 ? usual : daysOf(positions);
  return days.length === 0 ? null : days.reduce((a, b) => (a > b ? a : b));
}

function figuresOf(
  positions: readonly PortfolioPosition[],
  day: string | null,
): Figures {
  // Cash has no cost, gain or day change: it is not a missing one.
  const invested = positions.filter(({ isCash }) => !isCash);
  const isCurrent = ({ dayChange }: PortfolioPosition) =>
    dayChange !== null && day !== null && dayChange.on >= day;
  return {
    value: addUp(positions.map(({ value }) => minorOf(value))),
    cost: addUp(
      invested.map(({ value, unrealizedGain }) =>
        // The server compares the cost with the value only where both are
        // known and in one currency.
        value && unrealizedGain
          ? BigInt(value.minor) - BigInt(unrealizedGain.minor)
          : null,
      ),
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
        entry.priceAsOf !== null &&
        day !== null &&
        entry.priceAsOf < day,
    ).length,
  };
}

function addQuantities(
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

/** Cost for each share, to four decimals past the currency's. */
export function averageOf(
  cost: Sum,
  quantity: PortfolioQuantity,
  { code, scale }: { code: string; scale: number },
): PortfolioPrice | null {
  const units = BigInt(quantity.units);
  if (cost.value === null || cost.missing > 0 || units === 0n) return null;
  const scaled = cost.value * 10n ** BigInt(quantity.scale);
  const half = units / 2n;
  return {
    code,
    scale,
    units: ((scaled + (scaled < 0n ? -half : half)) / units).toString(),
  };
}

function joinPositions(
  key: string,
  positions: readonly PortfolioPosition[],
  day: string | null,
  currency: { code: string; scale: number },
): HoldingRow {
  const [first] = positions;
  const kind = kindOf(first);
  const figures = figuresOf(positions, day);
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
  const priced = positions.flatMap(({ priceAsOf }) => priceAsOf ?? []);
  return {
    ...figures,
    key,
    holdingId: first.holdingId,
    kind,
    ticker: isCash ? null : first.ticker,
    name: isCash
      ? [...new Set(positions.flatMap(({ name }) => name ?? []))].join(', ')
      : first.name,
    isShort: first.side === 'short',
    quantity,
    price: !isCash && samePrice ? first.price : null,
    priceAsOf:
      isCash || priced.length === 0
        ? null
        : priced.reduce((a, b) => (a < b ? a : b)),
    averageCost: quantity && averageOf(figures.cost, quantity, currency),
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
  { search, accountId, kind }: HoldingFilter,
  grouping: Grouping,
  day: string | null,
  currency: { code: string; scale: number },
): HoldingRow[] {
  const groups = new Map<string, PortfolioPosition[]>();
  for (const position of positions) {
    if (accountId !== null && position.accountId !== accountId) continue;
    if (kind !== null && kindOf(position) !== kind) continue;
    const key = [
      position.isCash ? 'cash' : `${position.holdingId}:${position.side}`,
      ...(grouping === 'account' ? [position.accountId] : []),
    ].join(':');
    groups.set(key, [...(groups.get(key) ?? []), position]);
  }
  const wanted = search.trim().toLowerCase();
  return [...groups]
    .filter(([, members]) =>
      members.some(({ ticker, name }) =>
        `${ticker ?? ''} ${name ?? ''}`.toLowerCase().includes(wanted),
      ),
    )
    .map(([key, members]) => joinPositions(key, members, day, currency));
}

/** Rows added up, for the table's last line and each group's first. */
export function totalOf(rows: readonly HoldingRow[]): Figures {
  const total = (key: 'value' | 'cost' | 'gain' | 'day'): Sum => {
    const parts = rows.map(row => row[key]);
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
    gain: total('gain'),
    day: total('day'),
    dayBase: rows.reduce((sum, { dayBase }) => sum + dayBase, 0n),
    waiting: rows.reduce((sum, { waiting }) => sum + waiting, 0),
  };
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
  'name',
  'quantity',
  'price',
  'day',
  'dayPercent',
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

function sortValue(row: HoldingRow, key: SortKey): number | string | null {
  switch (key) {
    case 'name':
      return (row.ticker ?? row.name ?? '').toLowerCase();
    case 'quantity':
      return decimal(row.quantity);
    case 'price':
      return decimal(row.price);
    case 'dayPercent':
      return percentOf(row.day.value, row.dayBase);
    case 'averageCost':
      return decimal(row.averageCost);
    case 'gainPercent':
      return percentOf(row.gain.value, row.cost.value);
    default: {
      const { value } = row[key];
      return value === null ? null : Number(value);
    }
  }
}

/** Sorted, with what is not known last either way. */
export function sortRows(
  rows: readonly HoldingRow[],
  { key, isDescending }: Sort,
): HoldingRow[] {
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
): RowGroup[] {
  const ids: readonly string[] =
    grouping === 'combined'
      ? ['all']
      : grouping === 'kind'
        ? HOLDING_KINDS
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
