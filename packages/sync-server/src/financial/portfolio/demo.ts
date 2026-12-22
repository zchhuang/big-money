import type { SourceBatch } from '#financial/models';

import type { SourceActivity, SourcePosition, SourceSecurity } from './models';
import { holdingValue } from './valuation';

// An invented investor for the demo budget (W5.1): three brokers, nine
// months of reads, and every state the portfolio screens show. One fund is
// held at two brokers, three holdings have no cost from the broker (one
// worked out from its trades, one in part, one not at all), three funds are
// priced a day late, and one broker's own total is off. Every name, figure and ID is made
// up, and the same on every run. It ends on a fixed day, so screenshots do
// not change with the calendar.

const usd = { code: 'USD', scale: 2 };
const FIRST = '2026-03-02';
const LAST = '2026-12-10';
// Read weekly until here, then daily.
const DAILY_FROM = '2026-11-02';

type DemoSecurity = {
  name: string;
  type: string;
  /** The last price in cents, and the one before. */
  last: number;
  before: number;
  /** A year's growth, for the prices before those. */
  growth: number;
};
const SECURITIES: Record<string, DemoSecurity> = {
  HTMX: security('Harbor Total Market ETF', 'etf', 28416, 28291, 0.16),
  NWIX: security('Northway International ETF', 'etf', 7138, 7166, 0.09),
  ALDR: security('Alder Semiconductor', 'equity', 19244, 18802, 0.42),
  DMNT: security('Dunmont Software', 'equity', 24190, 24375, 0.21),
  BRKW: security('Brookwell Health', 'equity', 11807, 11740, -0.08),
  FERN: security('Fernway Foods', 'equity', 5215, 5215, 0.06),
  PRLN: security('Perrin Logistics', 'equity', 8430, 8312, 0.04),
  CNDL: security('Candela Energy', 'equity', 3862, 3931, -0.12),
  KSTL: security('Kestrel Robotics', 'equity', 6172, 6090, 0.3),
  OAKR: security('Oakridge Property Trust', 'equity', 4410, 4396, -0.03),
  CBAX: security('Calder Core Bond Fund', 'mutual fund', 984, 985, -0.01),
  MT50: security('Meridian Target 2050 Fund', 'mutual fund', 3127, 3119, 0.13),
  MSTV: security('Meridian Stable Value Fund', 'mutual fund', 1402, 1401, 0.03),
  MSCX: security('Meridian Small Cap Index', 'mutual fund', 2105, 2098, 0.08),
};
function security(
  name: string,
  type: string,
  last: number,
  before: number,
  growth: number,
): DemoSecurity {
  return { name, type, last, before, growth };
}

type DemoLot = { on: string; thousandths: number; cents: number };
type DemoHolding = {
  ticker: string;
  /** What was bought before the first read. */
  lots: DemoLot[];
  /** The broker sends no cost. */
  isCostUnknown?: boolean;
};
type DemoAccount = {
  id: string;
  name: string;
  /** Cash on the first day, in cents. */
  cash: number;
  holdings: DemoHolding[];
  /** The funds' price is the trading day's before. */
  isLate?: boolean;
  /** What the broker's own total has and its holdings do not. */
  offBy?: number;
};
function lot(on: string, thousandths: number, cents: number): DemoLot {
  return { on, thousandths, cents };
}
const ACCOUNTS: DemoAccount[] = [
  {
    id: 'demo-brokerage',
    name: 'Brokerage',
    cash: 1086442,
    holdings: [
      {
        ticker: 'HTMX',
        lots: [
          lot('2023-05-15', 70_000, 19840),
          lot('2024-02-12', 40_000, 22175),
          lot('2025-03-10', 20_000, 24012),
        ],
      },
      // Its broker sends no cost; the trades read explain 60 of its shares.
      {
        ticker: 'NWIX',
        lots: [
          lot('2024-06-03', 150_000, 6240),
          lot('2025-02-10', 60_000, 6240),
        ],
        isCostUnknown: true,
      },
      { ticker: 'ALDR', lots: [lot('2024-01-22', 64_000, 8820)] },
      { ticker: 'DMNT', lots: [lot('2023-09-11', 38_000, 15605)] },
      // Its broker sends no cost; the trades read explain all of it.
      {
        ticker: 'BRKW',
        lots: [lot('2025-08-04', 45_000, 13150)],
        isCostUnknown: true,
      },
      { ticker: 'FERN', lots: [lot('2024-11-18', 80_000, 4666)] },
      { ticker: 'PRLN', lots: [lot('2025-05-19', 55_000, 7995)] },
      { ticker: 'CNDL', lots: [lot('2025-01-13', 150_000, 4490)] },
      {
        ticker: 'KSTL',
        lots: [lot('2022-04-04', 75_000, 0)],
        isCostUnknown: true,
      },
    ],
  },
  {
    id: 'demo-roth',
    name: 'Roth IRA',
    cash: 121240,
    holdings: [
      { ticker: 'HTMX', lots: [lot('2024-01-08', 50_000, 21230)] },
      { ticker: 'CBAX', lots: [lot('2024-01-08', 412_335, 1031)] },
      { ticker: 'OAKR', lots: [lot('2024-03-04', 80_000, 4620)] },
    ],
  },
  {
    id: 'demo-401k',
    name: '401(k)',
    cash: 0,
    isLate: true,
    offBy: 21240,
    holdings: [
      { ticker: 'MT50', lots: [lot('2023-01-06', 920_442, 2226)] },
      { ticker: 'MSTV', lots: [lot('2023-01-06', 812_900, 1310)] },
      { ticker: 'MSCX', lots: [lot('2023-01-06', 298_114, 1860)] },
    ],
  },
];

type DemoEvent = {
  account: string;
  on: string;
  what: 'deposit' | 'buy' | 'sell' | 'dividend' | 'contribution';
  ticker?: string;
  thousandths?: number;
  /** Cash, for what is not a trade. */
  cents?: number;
};

// Weekdays only; the year's market holidays do not matter to a demo.
function tradingDays() {
  const days: string[] = [];
  const day = new Date(`${FIRST}T00:00:00Z`);
  for (;;) {
    const date = day.toISOString().slice(0, 10);
    if (date > LAST) return days;
    if (day.getUTCDay() % 6 !== 0) days.push(date);
    day.setUTCDate(day.getUTCDate() + 1);
  }
}

function demoEvents(days: readonly string[]): DemoEvent[] {
  const events: DemoEvent[] = [];
  const onOrAfter = (date: string) => days.find(day => day >= date) ?? LAST;
  for (let month = 4; month <= 12; month++) {
    const prefix = `2026-${String(month).padStart(2, '0')}`;
    events.push({
      account: 'demo-brokerage',
      on: onOrAfter(`${prefix}-05`),
      what: 'deposit',
      cents: 100_000,
    });
    if (month < 12) {
      events.push({
        account: 'demo-roth',
        on: onOrAfter(`${prefix}-15`),
        what: 'deposit',
        cents: 50_000,
      });
    }
  }
  // Every second Friday's pay buys the target fund directly.
  days
    .filter(day => new Date(day).getUTCDay() === 5)
    .forEach((on, index) => {
      if (index % 2 === 0) {
        events.push({
          account: 'demo-401k',
          on,
          what: 'contribution',
          ticker: 'MT50',
          thousandths: 13_000,
        });
      }
    });
  const taxable = 'demo-brokerage';
  events.push(
    {
      account: 'demo-roth',
      on: '2026-04-06',
      what: 'buy',
      ticker: 'HTMX',
      thousandths: 4_500,
    },
    {
      account: taxable,
      on: '2026-07-06',
      what: 'buy',
      ticker: 'HTMX',
      thousandths: 10_000,
    },
    {
      account: taxable,
      on: '2026-10-05',
      what: 'buy',
      ticker: 'HTMX',
      thousandths: 8_212,
    },
    {
      account: taxable,
      on: '2026-11-09',
      what: 'sell',
      ticker: 'CNDL',
      thousandths: 30_000,
    },
    {
      account: taxable,
      on: '2026-12-09',
      what: 'buy',
      ticker: 'FERN',
      thousandths: 10_000,
    },
    { account: taxable, on: '2026-08-18', what: 'deposit', cents: -250_000 },
  );
  for (const [on, rate] of [
    ['2026-03-23', 91],
    ['2026-06-22', 93],
    ['2026-09-21', 94],
  ] as const) {
    events.push(
      {
        account: taxable,
        on,
        what: 'dividend',
        ticker: 'HTMX',
        cents: rate * 130,
      },
      {
        account: 'demo-roth',
        on,
        what: 'dividend',
        ticker: 'HTMX',
        cents: rate * 50,
      },
    );
  }
  return events.sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : 0));
}

// Prices in cents for every trading day, ending on the two given above.
function demoPrices(days: readonly string[]) {
  let seed = 11;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const market = days.map(() => (random() + random() + random() - 1.5) * 0.009);
  return new Map(
    Object.entries(SECURITIES).map(([ticker, entry]) => {
      const prices = new Array<number>(days.length);
      prices[days.length - 1] = entry.last;
      let price = entry.before;
      for (let index = days.length - 2; index >= 0; index--) {
        prices[index] = Math.round(price);
        const own = (random() - 0.5) * 0.008;
        const calm = entry.type === 'mutual fund' ? 0.4 : 1;
        price /= 1 + entry.growth / 252 + (market[index] + own) * calm;
      }
      return [ticker, prices] as const;
    }),
  );
}

function centsPrice(cents: number) {
  return { code: 'USD', scale: 2, units: String(cents) };
}
function worth(thousandths: number, cents: number) {
  const value = holdingValue(
    { units: String(thousandths), scale: 3 },
    centsPrice(cents),
    'long',
    usd,
  );
  return Number(value?.minor ?? 0);
}

/** One broker's reads, oldest first; the last brings all of its activity. */
function accountBatches(
  account: DemoAccount,
  days: readonly string[],
  prices: ReadonlyMap<string, readonly number[]>,
  events: readonly DemoEvent[],
): SourceBatch[] {
  const priceOf = (ticker: string, day: number) =>
    prices.get(ticker)?.[day] ?? 0;
  const lots = new Map(
    account.holdings.map(holding => [holding.ticker, [...holding.lots]]),
  );
  let { cash } = account;
  const activity: SourceActivity[] = [];

  function record(event: DemoEvent, day: number) {
    const { on, what, ticker, thousandths = 0 } = event;
    const price = ticker ? priceOf(ticker, day) : 0;
    const isTrade = thousandths > 0;
    const cost = worth(thousandths, price);
    const change = isTrade
      ? what === 'sell'
        ? cost
        : -cost
      : (event.cents ?? 0);
    const held = ticker ? (lots.get(ticker) ?? []) : [];
    if (ticker && (what === 'buy' || what === 'contribution')) {
      lots.set(ticker, [...held, { on, thousandths, cents: price }]);
    }
    if (ticker && what === 'sell') {
      const [oldest, ...rest] = held;
      lots.set(ticker, [
        { ...oldest, thousandths: oldest.thousandths - thousandths },
        ...rest,
      ]);
    }
    // A contribution comes from pay, not from the account's cash.
    if (what !== 'contribution') cash += change;
    activity.push({
      externalId: `${account.id}-${on}-${what}-${ticker ?? 'cash'}`,
      sourceAccountId: account.id,
      securityExternalId: ticker ?? null,
      date: on,
      type:
        what === 'sell'
          ? 'sell'
          : what === 'buy' || what === 'contribution'
            ? 'buy'
            : 'cash',
      subtype: what === 'deposit' && change < 0 ? 'withdrawal' : what,
      quantity: {
        units: String(what === 'sell' ? -thousandths : thousandths),
        scale: 3,
      },
      price: isTrade ? centsPrice(price) : null,
      amount: { ...usd, minor: String(change) },
      fees: null,
      description: ticker ? `${what} ${ticker}` : what,
    });
  }

  // Bought before the first read, and within the two years a broker sends.
  activity.push(
    ...account.holdings.flatMap(({ ticker, lots: bought }) =>
      bought
        .filter(({ on }) => on >= '2024-12-10')
        .map(({ on, thousandths, cents }): SourceActivity => ({
          externalId: `${account.id}-${on}-buy-${ticker}`,
          sourceAccountId: account.id,
          securityExternalId: ticker,
          date: on,
          type: 'buy',
          subtype: 'buy',
          quantity: { units: String(thousandths), scale: 3 },
          price: centsPrice(cents),
          amount: { ...usd, minor: String(-worth(thousandths, cents)) },
          fees: null,
          description: `buy ${ticker}`,
        })),
    ),
  );

  const batches: SourceBatch[] = [];
  let next = 0;
  const own = events.filter(event => event.account === account.id);
  days.forEach((date, day) => {
    while (next < own.length && own[next].on <= date) record(own[next++], day);
    const isRead =
      day === 0 ||
      date >= DAILY_FROM ||
      new Date(date).getUTCDay() === 5 ||
      date === LAST;
    if (!isRead) return;

    const priced = account.isLate ? Math.max(day - 1, 0) : day;
    const positions = account.holdings.map((holding): SourcePosition => {
      const held = lots.get(holding.ticker) ?? [];
      const thousandths = held.reduce((sum, l) => sum + l.thousandths, 0);
      const price = priceOf(holding.ticker, priced);
      const cost = held.reduce(
        (sum, l) => sum + worth(l.thousandths, l.cents),
        0,
      );
      return {
        securityExternalId: holding.ticker,
        side: 'long',
        quantity: { units: String(thousandths), scale: 3 },
        price: centsPrice(price),
        priceAsOf: days[priced],
        value: { ...usd, minor: String(worth(thousandths, price)) },
        costBasis: holding.isCostUnknown
          ? null
          : { ...usd, minor: String(cost) },
        // Only this broker sends its lots.
        taxLots:
          holding.ticker === 'HTMX'
            ? held.map(l => ({
                quantity: { units: String(l.thousandths), scale: 3 },
                costBasis: {
                  ...usd,
                  minor: String(worth(l.thousandths, l.cents)),
                },
                purchasedOn: l.on,
              }))
            : [],
      };
    });
    if (cash > 0) {
      positions.push({
        securityExternalId: 'SWEEP',
        side: 'long',
        quantity: { units: String(cash), scale: 2 },
        price: { code: 'USD', units: '1', scale: 0 },
        priceAsOf: null,
        value: { ...usd, minor: String(cash) },
        costBasis: null,
        taxLots: [],
      });
    }
    const total = positions.reduce(
      (sum, { value }) => sum + Number(value?.minor ?? 0),
      0,
    );
    const observedAt = `${date}T22:00:00Z`;
    const securities = account.holdings.map(({ ticker }): SourceSecurity => ({
      externalId: ticker,
      name: SECURITIES[ticker].name,
      ticker,
      figi: null,
      type: SECURITIES[ticker].type,
      subtype: null,
      isCashEquivalent: false,
      closePrice: centsPrice(priceOf(ticker, priced)),
      closePriceAsOf: days[priced],
    }));
    securities.push({
      externalId: 'SWEEP',
      name: 'Money market sweep',
      ticker: null,
      figi: null,
      type: 'cash',
      subtype: 'money market',
      isCashEquivalent: true,
      closePrice: null,
      closePriceAsOf: null,
    });
    batches.push({
      source: { provider: 'demo-broker', connectionId: account.id },
      version: Number(date.replaceAll('-', '')),
      observedAt,
      accounts: [
        {
          externalId: account.id,
          definition: {
            name: account.name,
            type: 'investment',
            currency: usd,
          },
          balance: {
            current: { ...usd, minor: String(total + (account.offBy ?? 0)) },
            asOf: observedAt,
          },
        },
      ],
      transactions: [],
      coverage: { kind: 'partial', removed: [] },
      rejected: [],
      securities,
      holdings: [{ sourceAccountId: account.id, positions }],
      ...(date === LAST
        ? {
            activity: {
              window: { from: '2024-12-10', to: LAST },
              readAt: observedAt,
              records: activity,
            },
          }
        : {}),
    });
  });
  return batches;
}

/** The demo investor's reads: each broker's in order, oldest first. */
export function demoPortfolioBatches(): SourceBatch[] {
  const days = tradingDays();
  const prices = demoPrices(days);
  const events = demoEvents(days);
  return ACCOUNTS.flatMap(account =>
    accountBatches(account, days, prices, events),
  );
}

/**
 * Each demo security's close on every demo trading day, oldest first, for
 * the market-data fixture that stands in for Tiingo on dev and e2e servers.
 */
export function demoCloses(): Array<{
  ticker: string;
  name: string;
  type: string;
  /** A year's growth, for prices before the first read. */
  growth: number;
  closes: Array<{ day: string; cents: number }>;
}> {
  const days = tradingDays();
  const prices = demoPrices(days);
  return Object.entries(SECURITIES).map(([ticker, { name, type, growth }]) => ({
    ticker,
    name,
    type,
    growth,
    closes: days.map((day, index) => ({
      day,
      cents: prices.get(ticker)?.[index] ?? 0,
    })),
  }));
}
