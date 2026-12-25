import type { MarketHistory } from '@actual-app/core/types/models';
import { Command } from 'commander';

import { withConnection } from '#connection';

import { decimalOf, registerMarketCommand } from './market';

// The engine stands in for the server: what it was sent, and what it said.
const sent: [string, unknown][] = [];
let answers: Record<string, unknown> = {};

vi.mock('#connection', () => ({
  withConnection: vi.fn((_opts, fn) =>
    fn(
      {},
      {
        send: async (name: string, args?: { symbol?: string }) => {
          sent.push([name, args]);
          return answers[`${name}:${args?.symbol ?? ''}`] ?? answers[name];
        },
      },
    ),
  ),
}));

const usd = (units: string, scale = 2) => ({ code: 'USD', scale, units });
const bar = (day: string, close: string) => ({
  day,
  open: usd(close),
  high: usd(close),
  low: usd(close),
  close: usd(close),
  adjClose: usd(close),
  volume: 1000,
});

const FIXA: MarketHistory = {
  instrument: {
    symbol: 'FIXA',
    name: 'Fixture A Fund',
    assetType: 'etf',
    exchange: 'NYSE',
    isActive: true,
  },
  range: null,
  from: '2026-12-14',
  to: '2026-12-16',
  interval: 'daily',
  bars: [bar('2026-12-14', '10000'), bar('2026-12-16', '10225')],
  through: '2026-12-16',
  historyStart: '2001-05-24',
  stale: false,
  storedOnly: true,
  missingDays: ['2026-12-15'],
  missingDayCount: 1,
  summary: {
    first: { day: '2026-12-14', close: usd('10000'), adjClose: usd('10000') },
    last: { day: '2026-12-16', close: usd('10225'), adjClose: usd('10225') },
    days: 2,
    priceReturnPct: 2.25,
    totalReturnPct: 2.25,
    annualizedReturnPct: null,
    maxDrawdown: null,
    highestClose: { day: '2026-12-16', close: usd('10225') },
    lowestClose: { day: '2026-12-14', close: usd('10000') },
  },
};

let stdout: string;
let stderr: string;

async function run(args: string[]) {
  const program = new Command();
  program.option('--format <format>', 'format', 'json');
  program.exitOverride();
  registerMarketCommand(program);
  await program.parseAsync(['node', 'test', ...args]);
}

beforeEach(() => {
  sent.length = 0;
  answers = {};
  stdout = '';
  stderr = '';
  vi.spyOn(process.stdout, 'write').mockImplementation(chunk => {
    stdout += String(chunk);
    return true;
  });
  vi.spyOn(process.stderr, 'write').mockImplementation(chunk => {
    stderr += String(chunk);
    return true;
  });
});
afterEach(() => vi.restoreAllMocks());

describe('actual market history', () => {
  it('asks for each ticker without a budget, and prints CSV with gaps on stderr', async () => {
    answers['market-data-history'] = { data: FIXA };
    await run([
      '--format',
      'csv',
      'market',
      'history',
      'fixa',
      '--from',
      '2026-12-14',
      '--interval',
      'weekly',
      '--fields',
      'close,volume',
    ]);
    expect(sent).toEqual([
      [
        'market-data-history',
        {
          symbol: 'FIXA',
          from: '2026-12-14',
          interval: 'weekly',
          refresh: true,
        },
      ],
    ]);
    expect(vi.mocked(withConnection).mock.calls[0][2]).toEqual({
      mutates: false,
      skipBudget: true,
    });
    expect(stdout).toBe(
      'ticker,date,close,volume\nFIXA,2026-12-14,100.00,1000\nFIXA,2026-12-16,102.25,1000\n',
    );
    expect(stderr).toContain(
      'FIXA: 1 trading day(s) have no stored price: 2026-12-15.',
    );
    expect(stderr).toContain('nothing was fetched');
  });

  it('prints one summary row a ticker as a table, and JSON with exact prices', async () => {
    answers['market-data-history'] = { data: FIXA };
    await run([
      '--format',
      'table',
      'market',
      'history',
      'FIXA',
      'FIXB',
      '--range',
      '5y',
      '--summary',
      '--stored',
    ]);
    expect(sent.map(([, args]) => args)).toEqual([
      { symbol: 'FIXA', range: '5y', interval: 'daily', refresh: false },
      { symbol: 'FIXB', range: '5y', interval: 'daily', refresh: false },
    ]);
    expect(stdout).toContain('total_return_pct');
    expect(stdout).toContain('2.25');
    expect(stdout).toContain('102.25');

    stdout = '';
    await run(['market', 'history', 'FIXA']);
    const [printed] = JSON.parse(stdout);
    expect(printed.bars[1]).toEqual({
      date: '2026-12-16',
      open: '102.25',
      high: '102.25',
      low: '102.25',
      close: '102.25',
      adj_close: '102.25',
      volume: 1000,
    });
    expect(printed.summary).toMatchObject({
      total_return_pct: 2.25,
      last_close: '102.25',
    });
  });

  it('says what to do when a read-only key finds nothing stored', async () => {
    answers['market-data-history'] = { error: 'market-data-not-stored' };
    await expect(run(['market', 'history', 'NOPE'])).rejects.toThrow(
      'No prices are stored for NOPE yet',
    );
    await expect(
      run(['market', 'history', 'FIXA', '--from', 'yesterday']),
    ).rejects.toThrow('Invalid --from');
  });
});

describe('actual market search', () => {
  it('lists what matches and says when only stored tickers were searched', async () => {
    answers['market-data-search'] = {
      data: {
        source: 'stored',
        instruments: [FIXA.instrument],
      },
    };
    await run(['--format', 'csv', 'market', 'search', 'fixture', 'a']);
    expect(sent).toEqual([['market-data-search', { query: 'fixture a' }]]);
    expect(stdout).toBe(
      'ticker,name,type,exchange,active\nFIXA,Fixture A Fund,etf,NYSE,true\n',
    );
    expect(stderr).toContain('Only tickers already stored');
  });
});

describe('actual market watchlist', () => {
  it('gives one row a ticker, with its list, target and note', async () => {
    answers['watchlists-get'] = {
      data: [
        {
          id: 'w1',
          name: 'Ideas',
          createdAt: '2026-12-20T12:00:00.000Z',
          items: [
            {
              id: 'i1',
              symbol: 'FIXA',
              assetType: 'etf',
              note: 'A fixture note',
              target: {
                direction: 'below',
                price: { code: 'USD', scale: 2, minor: '4150' },
              },
              addedAt: '2026-12-20T12:00:01.000Z',
            },
          ],
        },
        { id: 'w2', name: 'Income', createdAt: '', items: [] },
      ],
    };
    await run(['--format', 'csv', 'market', 'watchlist']);
    expect(sent).toEqual([['watchlists-get', undefined]]);
    expect(stdout).toBe(
      'list,ticker,type,target,target_price,note,added\nIdeas,FIXA,etf,below,41.50,A fixture note,2026-12-20T12:00:01.000Z\n',
    );
    await run(['market', 'watchlist', 'Later']);
    expect(stderr).toContain(
      'No list is named Later. The lists: Ideas, Income.',
    );
  });
});

describe('actual market orders', () => {
  it('gives one row an order, as logged', async () => {
    answers['trade-orders-get'] = {
      data: [
        {
          id: 'o1',
          accountId: 'fixture-account',
          symbol: 'FIXA',
          assetType: 'etf',
          side: 'buy',
          size: { kind: 'shares', quantity: { units: '25', scale: 1 } },
          pricing: {
            type: 'limit',
            limit: { code: 'USD', scale: 2, minor: '4150' },
          },
          timeInForce: { kind: 'day' },
          status: 'placed',
          placedAt: '2026-12-21T15:10:00.000Z',
          brokerOrderId: 'C12ABCD',
          rationale: 'A fixture reason',
          notes: null,
          watchlistItemId: null,
          fillActivityIds: [],
          createdAt: '2026-12-21T15:00:00.000Z',
          updatedAt: '2026-12-21T15:10:00.000Z',
          isLikelyExpired: true,
        },
      ],
    };
    await run(['--format', 'csv', 'market', 'orders']);
    expect(sent).toEqual([['trade-orders-get', undefined]]);
    expect(stdout).toBe(
      'logged,placed,account,ticker,side,shares,amount,type,limit,stop,trail,time_in_force,good_till,status,likely_expired,broker_order,rationale,notes\n' +
        '2026-12-21T15:00:00.000Z,2026-12-21T15:10:00.000Z,fixture-account,FIXA,buy,2.5,,limit,41.50,,,day,,placed,true,C12ABCD,A fixture reason,\n',
    );
    await run(['market', 'orders', 'other']);
    expect(stderr).toContain('No order for OTHER is logged.');
  });
});

describe('prices as decimals', () => {
  it('keeps every digit', () => {
    expect(decimalOf(usd('5', 4))).toBe('0.0005');
    expect(decimalOf(usd('10225'))).toBe('102.25');
    expect(decimalOf(usd('7', 0))).toBe('7');
    expect(decimalOf(null)).toBeNull();
  });
});
