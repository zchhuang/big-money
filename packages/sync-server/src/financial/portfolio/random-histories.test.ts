import type {
  PortfolioAccountPoint,
  PortfolioDayChange,
} from '@actual-app/core/types/models';
import { describe, expect, it } from 'vitest';

import { dayChange, splitsByHolding } from './day-change';
import { accountHistory, portfolioHistory } from './history';
import type {
  Activity,
  ActivityCoverage,
  DailyClose,
  HoldingSnapshot,
  Position,
  Security,
} from './models';
import { addDays } from './trading-days';

// Made-up accounts whose true history is known, read as a broker would show
// them: trades settle late, records come late or never, deposits sit in cash
// nobody lists. Every figure worked out from the reads must be the true one or
// unknown. A seed names each history, so a failure can be run again.

const usd = { code: 'USD', scale: 2 };
const source = { provider: 'fixture', connectionId: 'one' };
const FUNDS = ['alder', 'birch'] as const;
type Fund = (typeof FUNDS)[number];
const DAYS = 25;

const securities = new Map<string, Security>(
  [...FUNDS, 'usd'].map(id => [
    id,
    {
      id,
      name: id,
      ticker: null,
      figi: null,
      type: id === 'usd' ? 'cash' : 'etf',
      subtype: null,
      isCashEquivalent: id === 'usd',
      closePrice: null,
      closePriceAsOf: null,
    },
  ]),
);

// mulberry32: the same numbers for a seed on every machine.
function randomOf(seed: number) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
  return {
    chance: (odds: number) => next() < odds,
    within: (low: number, high: number) =>
      low + Math.floor(next() * (high - low + 1)),
    pick: <T>(from: readonly T[]) => from[Math.floor(next() * from.length)],
  };
}

/**
 * `complete`: every record and settlement comes the same day. `settling`: the
 * shares or the cash of some trades and deposits come days later, and the new
 * price and new share count of some splits a day apart. `messy`:
 * records also come late, early, or never.
 */
type Broker = 'complete' | 'settling' | 'messy';
/**
 * `listed`: the broker shows the cash. `unlisted`: it does not. `invested`: it
 * does not, and all that comes in buys shares, as in a 401(k).
 */
type Cash = 'listed' | 'unlisted' | 'invested';
type World = { seed: number; broker: Broker; cash: Cash };

type Day = {
  date: string;
  prices: Record<Fund, number>;
  shownPrices: Record<Fund, number>;
  splits: Set<Fund>;
};
type Ledger = { shares: Record<Fund, number>; cash: number };
const emptyLedger = (): Ledger => ({ shares: { alder: 0, birch: 0 }, cash: 0 });

/** Plays the days; every amount is whole cents and every count whole shares. */
function play({ seed, broker, cash: cashIs }: World) {
  const hasCash = cashIs === 'listed';
  const random = randomOf(seed);
  const days: Day[] = [];
  const snapshots: Array<HoldingSnapshot | null> = [];
  /** Each record with the day, by index, the broker first lists it. */
  const records: Array<{ record: Activity; postedOn: number }> = [];
  /** What is really owned, and what the broker shows. */
  const real = emptyLedger();
  const shown = emptyLedger();
  real.cash = shown.cash = 1_000_000;
  real.shares.alder = shown.shares.alder = random.within(10, 60);
  real.shares.birch = shown.shares.birch = random.within(10, 60);
  /** The real value less the money put in so far: what the market made. */
  const market: number[] = [];
  const putIn: number[] = [];
  let put = 0;
  const waiting: Array<{ on: number; settle: () => void }> = [];

  // No market holiday in the five weeks from here.
  const troubles: Array<{ index: number; sizes: Array<string | number> }> = [];
  let date = '2026-04-06';
  const prices: Record<Fund, number> = { alder: 10_000, birch: 4_000 };
  for (let index = 0; index < DAYS; index++) {
    if (index > 0) date = addDays(date, 1);
    while ([0, 6].includes(new Date(date).getUTCDay())) date = addDays(date, 1);
    const splits = new Set<Fund>();
    /** What the broker still shows for a price that has changed. */
    const oldPrices = new Map<Fund, number>();
    for (const fund of FUNDS) {
      // Even, so that a split halves it exactly.
      prices[fund] =
        2 *
        Math.round(
          (prices[fund] * (10_000 + random.within(-300, 300))) / 20_000,
        );
    }
    for (const due of waiting.filter(({ on }) => on === index)) due.settle();

    const events = index === 0 ? 0 : random.pick([0, 0, 1, 1, 2]);
    for (let event = 0; event < events; event++) {
      const fund = random.pick(FUNDS);
      const price = prices[fund];
      const kind = random.pick([
        'buy',
        'buy',
        'sell',
        'deposit',
        'deposit',
        'withdrawal',
        'dividend',
        'fee',
        'contribution',
        'shares in',
        'split',
      ] as const);
      const isInvested = ['contribution', 'shares in', 'split'].includes(kind);
      if (cashIs === 'invested' && !isInvested) continue;
      const count = random.within(1, 8);
      // Round amounts repeat, as a person's do.
      const amount = random.chance(0.3)
        ? random.pick([50_000, 100_000])
        : random.within(1_000, 90_000);
      let shares = 0;
      let cash = 0;
      let external = 0;
      let type: Activity['type'] = 'cash';
      let subtype: string = kind;
      let recorded = 0;
      switch (kind) {
        case 'buy':
          [shares, cash, type] = [count, -count * price, 'buy'];
          break;
        case 'sell':
          if (real.shares[fund] <= count || shown.shares[fund] <= count) {
            continue;
          }
          [shares, cash, type] = [-count, count * price, 'sell'];
          break;
        case 'deposit':
          cash = external = amount;
          break;
        case 'withdrawal':
          cash = external = -amount;
          break;
        case 'dividend':
          cash = random.within(100, 9_000);
          break;
        case 'fee':
          [cash, type, subtype] = [-random.within(100, 900), 'fee', 'fee'];
          break;
        // A 401(k)'s: no cash line reports the money.
        case 'contribution':
          [shares, external, type] = [count, count * price, 'buy'];
          recorded = -count * price;
          break;
        case 'shares in':
          [shares, external, type] = [count, count * price, 'transfer'];
          subtype = 'transfer';
          break;
        case 'split':
          // No issuer splits a fund twice in a week.
          if (
            shown.shares[fund] !== real.shares[fund] ||
            splits.has(fund) ||
            days.slice(-5).some(day => day.splits.has(fund))
          ) {
            continue;
          }
          [shares, type] = [real.shares[fund], 'transfer'];
          break;
        default:
          throw new Error(kind);
      }
      const trouble =
        broker === 'complete' ||
        !random.chance(0.3) ||
        // Nothing the broker lists shows this one: no read could tell.
        (!hasCash && shares === 0)
          ? 'none'
          : kind === 'split' && random.chance(0.7)
            ? random.pick(['price first', 'count first'] as const)
            : broker === 'settling'
              ? 'settles late'
              : random.pick(['settles late', 'late', 'late', 'never'] as const);
      // Two of one size at once, one not posted and one not settled, show the
      // same reads as one posted late: nothing could tell them apart.
      const sizes = [shares && `${fund} ${Math.abs(shares)}`, Math.abs(cash)];
      if (trouble !== 'none') {
        const isAmbiguous = troubles.some(
          other =>
            index - other.index <= 10 &&
            sizes.some(size => size && other.sizes.includes(size)),
        );
        if (isAmbiguous) continue;
        troubles.push({ index, sizes });
      }
      if (kind === 'split') {
        prices[fund] = price / 2;
        splits.add(fund);
      }
      real.shares[fund] += shares;
      real.cash += cash;
      put += external;

      // A split whose new price and new count come a day apart.
      if (trouble === 'count first') oldPrices.set(fund, price);
      const later =
        index + (trouble === 'price first' ? 1 : random.within(1, 2));
      const isSharesLate = shares !== 0 && (cash === 0 || random.chance(0.5));
      const show = (part: 'shares' | 'cash') => () => {
        if (part === 'shares') shown.shares[fund] += shares;
        else shown.cash += cash;
      };
      for (const part of ['shares', 'cash'] as const) {
        const isLate =
          trouble === 'price first' ||
          (trouble === 'settles late' && (part === 'shares') === isSharesLate);
        if (isLate) waiting.push({ on: later, settle: show(part) });
        else show(part)();
      }
      if (trouble === 'never') continue;
      records.push({
        postedOn:
          trouble === 'late'
            ? index + random.within(1, 3)
            : trouble === 'price first'
              ? later
              : index,
        record: {
          id: `${index}-${event}`,
          accountId: 'account',
          securityId: shares === 0 ? null : fund,
          date,
          type,
          subtype,
          quantity: { units: String(shares), scale: 0 },
          price: { code: 'USD', units: String(price), scale: 2 },
          amount: { ...usd, minor: String(recorded || cash) },
          fees: null,
          description: '',
          version: 1,
          source,
          missing: null,
        },
      });
    }

    const valueOf = ({ shares, cash }: Ledger) =>
      FUNDS.reduce((sum, fund) => sum + shares[fund] * prices[fund], cash);
    market.push(valueOf(real) - put);
    putIn.push(put);
    const shownPrices = {
      alder: oldPrices.get('alder') ?? prices.alder,
      birch: oldPrices.get('birch') ?? prices.birch,
    };
    days.push({ date, prices: { ...prices }, shownPrices, splits });
    const position = (
      securityId: string,
      units: number,
      scale: number,
      price: number,
    ): Position => ({
      securityId,
      side: units < 0 ? 'short' : 'long',
      quantity: { units: String(Math.abs(units)), scale },
      price: { code: 'USD', units: String(price), scale: 2 },
      priceAsOf: date,
      value: null,
      costBasis: null,
      taxLots: [],
    });
    const at = `${date}T22:00:00Z`;
    const isOff = index > 0 && random.chance(0.05);
    snapshots.push(
      isOff
        ? null
        : {
            id: String(index),
            accountId: 'account',
            source,
            version: index + 1,
            observedAt: at,
            confirmedVersion: index + 1,
            confirmedAt: at,
            positions: [
              ...FUNDS.map(fund =>
                position(fund, shown.shares[fund], 0, shownPrices[fund]),
              ),
              ...(hasCash ? [position('usd', shown.cash, 2, 100)] : []),
            ],
          },
    );
  }
  return { days, snapshots, records, market, putIn };
}
type Played = ReturnType<typeof play>;

/** What the server works out from everything the broker listed by one day. */
function readOn({ days, snapshots, records }: Played, today: number) {
  const reads = snapshots.slice(0, today + 1).filter(read => read !== null);
  const activity = records
    .filter(({ postedOn }) => postedOn <= today)
    .map(({ record }) => record);
  const coverage: ActivityCoverage = {
    source,
    from: '2026-01-01',
    to: days[today].date,
    readAt: `${days[today].date}T23:00:00Z`,
    refusedOn: [],
  };
  const history = accountHistory(
    reads,
    activity,
    [coverage],
    securities,
    new Map(),
    usd,
  );
  const closes = new Map<string, DailyClose[]>(
    FUNDS.map(fund => [
      fund,
      reads.map(read => ({
        securityId: fund,
        day: read.observedAt.slice(0, 10),
        price: {
          code: 'USD',
          units: String(days[Number(read.id)].shownPrices[fund]),
          scale: 2,
        },
      })),
    ]),
  );
  const held = reads[reads.length - 1];
  const changes = FUNDS.map(fund => {
    const position = held.positions.find(entry => entry.securityId === fund);
    const change =
      position &&
      dayChange(
        position,
        securities,
        usd,
        {
          closes,
          holdingIds: new Map(),
          splits: splitsByHolding(activity, new Map()),
        },
        coverage,
        reads,
        activity,
      );
    return { fund, position, change: change ?? null, on: Number(held.id) };
  });
  return { history, changes };
}

/** Why a point's figures are not the true ones; null when right or unknown. */
function wrongPoint(
  { days, market, putIn }: Played,
  history: readonly PortfolioAccountPoint[],
  point: PortfolioAccountPoint,
) {
  if (point.added === null || point.addedSince === null) return null;
  const from = days.findIndex(({ date }) => date === point.addedSince);
  const to = days.findIndex(({ date }) => date === point.date);
  const before = history.find(({ date }) => date === point.addedSince);
  const added = Number(point.added.minor);
  const gained =
    Number(point.value?.minor) - Number(before?.value?.minor) - added;
  const isRight =
    added === putIn[to] - putIn[from] && gained === market[to] - market[from];
  return isRight
    ? null
    : `${point.addedSince} to ${point.date}: added ${added}, gained ${gained}; really ${putIn[to] - putIn[from]} and ${market[to] - market[from]}`;
}
function wrongChange(
  { days }: Played,
  {
    fund,
    position,
    change,
    on,
  }: {
    fund: Fund;
    position: Position | undefined;
    change: PortfolioDayChange | null;
    on: number;
  },
) {
  if (change === null || !position) return null;
  const now = days[on];
  const units = Number(position.quantity.units);
  // The change is from the close of `since`, the trading day before or,
  // after days with no read, an earlier one. After a split, that price is
  // for two of today's shares.
  const from = days.findIndex(({ date }) => date === change.since);
  const splits = days
    .slice(from + 1, on + 1)
    .filter(day => day.splits.has(fund)).length;
  const before = days[from].prices[fund] / 2 ** splits;
  const really = units * (now.prices[fund] - before);
  return Math.abs(Number(change.amount.minor) - really) < 1
    ? null
    : `${fund} on ${now.date}: ${change.amount.minor}; really ${really}`;
}

/** The part of the days after the first that some two checkpoints span. */
function shareKnown(
  histories: ReadonlyArray<readonly PortfolioAccountPoint[]>,
) {
  let known = 0;
  let all = 0;
  for (const history of histories) {
    all += history.length - 1;
    for (const { date, addedSince } of history) {
      if (addedSince === null) continue;
      known += history.filter(
        point => point.date > addedSince && point.date <= date,
      ).length;
    }
  }
  return known / all;
}

const HISTORIES = 250;
/** Under three seconds each on a laptop; a CI machine took over five. */
const TIME_LIMIT = 60_000;

describe('random account histories', { timeout: TIME_LIMIT }, () => {
  it.each<[Broker, Cash, number]>([
    ['complete', 'listed', 0.99],
    ['settling', 'listed', 0.9],
    ['messy', 'listed', 0.5],
    ['complete', 'unlisted', 0],
    ['messy', 'unlisted', 0],
    ['complete', 'invested', 0.99],
    ['settling', 'invested', 0.9],
  ])(
    'are right or unknown, whatever day they are read: %s, cash %s',
    (broker, cash, atLeast) => {
      const wrong: string[] = [];
      const last: PortfolioAccountPoint[][] = [];
      for (let seed = 0; seed < HISTORIES; seed++) {
        const played = play({ seed, broker, cash });
        for (let today = 0; today < DAYS; today++) {
          const { history, changes } = readOn(played, today);
          for (const reason of [
            ...history.map(point => wrongPoint(played, history, point)),
            ...changes.map(change => wrongChange(played, change)),
          ]) {
            if (reason) wrong.push(`seed ${seed}, read ${today}: ${reason}`);
          }
          if (today === DAYS - 1) last.push(history);
        }
      }
      expect(wrong.slice(0, 5)).toEqual([]);
      // Unknown everywhere would be right too.
      expect(shareKnown(last)).toBeGreaterThanOrEqual(atLeast);
    },
  );

  it('are right or unknown when two accounts are added up', () => {
    const wrong: string[] = [];
    const last: PortfolioAccountPoint[][] = [];
    for (let seed = 0; seed < HISTORIES; seed++) {
      const both = [seed, seed + HISTORIES].map(one =>
        play({ seed: one, broker: 'settling', cash: 'listed' }),
      );
      const [{ points }] = portfolioHistory(
        both.map(played => ({
          currency: usd,
          history: readOn(played, DAYS - 1).history,
        })),
      );
      const sum = (key: 'market' | 'putIn') =>
        both[0][key].map((value, day) => value + both[1][key][day]);
      const together = {
        ...both[0],
        market: sum('market'),
        putIn: sum('putIn'),
      };
      for (const point of points) {
        // On a day one account was not read, its value is an older one.
        const isRead = [point.date, point.addedSince].every(date =>
          both.every(({ days, snapshots }) =>
            snapshots.some(
              (read, day) => read !== null && days[day].date === date,
            ),
          ),
        );
        const reason = isRead && wrongPoint(together, points, point);
        if (reason) wrong.push(`seed ${seed}: ${reason}`);
      }
      last.push(points);
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(shareKnown(last)).toBeGreaterThanOrEqual(0.8);
  });
});
