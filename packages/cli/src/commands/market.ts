// `actual market`: public prices kept on the server (W5.8, MARKET_DATA.md).
// No budget is opened. With a read-only key the server reads only what it
// has stored; with a login it brings a ticker up to date first.
import type {
  MarketBar,
  MarketHistory,
  MarketHistoryRange,
  MarketInterval,
  PortfolioMoney,
  PortfolioPrice,
  PortfolioQuantity,
  TradeOrder,
  Watchlist,
} from '@actual-app/core/types/models';
import { Option } from 'commander';
import type { Command } from 'commander';

import { withConnection } from '#connection';
import type { Engine } from '#connection';
import { printOutput } from '#output';

const RANGES = [
  '1m',
  '3m',
  '6m',
  'ytd',
  '1y',
  '5y',
  'max',
] as const satisfies readonly MarketHistoryRange[];
const INTERVALS = [
  'daily',
  'weekly',
  'monthly',
] as const satisfies readonly MarketInterval[];
const FIELDS = [
  'open',
  'high',
  'low',
  'close',
  'adjClose',
  'volume',
] as const satisfies readonly (keyof MarketBar)[];
type Field = (typeof FIELDS)[number];

const MAX_TICKERS = 10;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The exact decimal of a price: `units` × 10^-scale. */
export function decimalOf(price: PortfolioPrice | null): string | null {
  if (price === null) return null;
  const digits = price.units.padStart(price.scale + 1, '0');
  if (price.scale === 0) return digits;
  return `${digits.slice(0, -price.scale)}.${digits.slice(-price.scale)}`;
}

/** The exact decimal of an amount: `minor` × 10^-scale. */
function decimalOfMoney(money: PortfolioMoney): string | null {
  return decimalOf({
    code: money.code,
    scale: money.scale,
    units: money.minor,
  });
}

/** One row a ticker, with the list it is on. Prices are not here: no fetch. */
export function watchlistRowsOf(lists: Watchlist[], name?: string) {
  return lists
    .filter(list => !name || list.name.toLowerCase() === name.toLowerCase())
    .flatMap(list =>
      list.items.map(item => ({
        list: list.name,
        ticker: item.symbol,
        type: item.assetType,
        target: item.target?.direction ?? null,
        target_price: item.target ? decimalOfMoney(item.target.price) : null,
        note: item.note,
        added: item.addedAt,
      })),
    );
}

function decimalOfQuantity(quantity: PortfolioQuantity): string | null {
  return decimalOf({ code: '', scale: quantity.scale, units: quantity.units });
}

/** One row an order, as logged; nothing is fetched. */
export function orderRowsOf(orders: TradeOrder[], ticker?: string) {
  return orders
    .filter(order => !ticker || order.symbol === ticker.toUpperCase())
    .map(order => {
      const { pricing } = order;
      return {
        logged: order.createdAt,
        placed: order.placedAt,
        account: order.accountId,
        ticker: order.symbol,
        side: order.side,
        shares:
          order.size.kind === 'shares'
            ? decimalOfQuantity(order.size.quantity)
            : null,
        amount:
          order.size.kind === 'amount'
            ? decimalOfMoney(order.size.amount)
            : null,
        type: pricing.type,
        limit:
          pricing.type === 'limit' || pricing.type === 'stop-limit'
            ? decimalOfMoney(pricing.limit)
            : null,
        stop:
          pricing.type === 'stop' || pricing.type === 'stop-limit'
            ? decimalOfMoney(pricing.stop)
            : null,
        trail:
          pricing.type !== 'trailing-stop'
            ? null
            : pricing.trail.kind === 'amount'
              ? decimalOfMoney(pricing.trail.amount)
              : `${pricing.trail.percent}%`,
        time_in_force: order.timeInForce.kind,
        good_till:
          order.timeInForce.kind === 'good-till'
            ? order.timeInForce.date
            : null,
        status: order.status,
        likely_expired: order.isLikelyExpired,
        broker_order: order.brokerOrderId,
        rationale: order.rationale,
        notes: order.notes,
      };
    });
}

function parseDay(value: string, flag: string) {
  if (!DAY.test(value)) throw new Error(`Invalid ${flag}: use YYYY-MM-DD.`);
  return value;
}

function parseFields(value: string): Field[] {
  const fields = value.split(',').map(field => field.trim());
  const unknown = fields.filter(
    field => !FIELDS.some(known => known === field),
  );
  if (unknown.length > 0 || fields.length === 0) {
    throw new Error(`Invalid --fields: use any of ${FIELDS.join(', ')}.`);
  }
  return FIELDS.filter(field => fields.includes(field));
}

/** What a refusal from the server means here. */
function explainRefusal(symbol: string, reason: string): string {
  switch (reason) {
    case 'market-data-not-stored':
      return `No prices are stored for ${symbol} yet. A read-only key reads only what the server has: look ${symbol} up in the app, or run this with a login, to fetch its whole history.`;
    case 'market-data-not-found':
      return `${symbol} is not a US stock, ETF or mutual fund the provider knows.`;
    case 'market-data-no-key':
      return 'No Tiingo key is saved. Add one in Settings, under Market data.';
    case 'market-data-rate-limited':
      return 'The free Tiingo allowance is used up for now. Try again later, or add --stored.';
    case 'market-data-invalid':
      return `${symbol} is not a ticker, or the days are wrong.`;
    case 'watchlists-not-configured':
      return 'This server keeps no watchlists: it has no encryption key set up.';
    case 'trade-orders-not-configured':
      return 'This server keeps no trade log: it has no encryption key set up.';
    case 'read-only-key':
      return 'This server is older than market history for read-only keys. Update Big Money.';
    default:
      return `The server could not give ${symbol}: ${reason}.`;
  }
}

function note(message: string) {
  process.stderr.write(`${message}\n`);
}

type HistoryOptions = {
  from?: string;
  to?: string;
  range?: MarketHistoryRange;
  interval: MarketInterval;
  fields?: Field[];
  stored: boolean;
  summary: boolean;
};

function rowsOf(history: MarketHistory, fields: readonly Field[]) {
  return history.bars.map(bar => {
    const row: Record<string, string | number | null> = {
      ticker: history.instrument.symbol,
      date: bar.day,
    };
    for (const field of fields) {
      row[field === 'adjClose' ? 'adj_close' : field] =
        field === 'volume' ? bar.volume : decimalOf(bar[field]);
    }
    return row;
  });
}

function summaryOf(history: MarketHistory) {
  const { summary } = history;
  return {
    ticker: history.instrument.symbol,
    from: history.from,
    to: history.to,
    days: summary?.days ?? 0,
    first_close: decimalOf(summary?.first.close ?? null),
    last_close: decimalOf(summary?.last.close ?? null),
    total_return_pct: summary?.totalReturnPct ?? null,
    price_return_pct: summary?.priceReturnPct ?? null,
    annualized_return_pct: summary?.annualizedReturnPct ?? null,
    max_drawdown_pct: summary?.maxDrawdown?.pct ?? null,
    highest_close: decimalOf(summary?.highestClose.close ?? null),
    lowest_close: decimalOf(summary?.lowestClose.close ?? null),
    missing_days: history.missingDayCount,
  };
}

/** The JSON form: prices as exact decimals. */
function jsonOf(history: MarketHistory, fields: readonly Field[]) {
  return {
    ...history,
    bars: rowsOf(history, fields).map(({ ticker: _ticker, ...row }) => row),
    summary: history.summary && {
      ...summaryOf(history),
      maxDrawdown: history.summary.maxDrawdown,
    },
  };
}

async function readHistories(
  engine: Engine,
  symbols: string[],
  options: HistoryOptions,
): Promise<MarketHistory[]> {
  const histories: MarketHistory[] = [];
  for (const symbol of symbols) {
    const result = await engine.send('market-data-history', {
      symbol,
      ...(options.from ? { from: options.from } : {}),
      ...(options.to ? { to: options.to } : {}),
      ...(options.range ? { range: options.range } : {}),
      interval: options.interval,
      refresh: !options.stored,
    });
    if ('error' in result) {
      throw new Error(explainRefusal(symbol, result.error));
    }
    histories.push(result.data);
  }
  return histories;
}

function tellGaps(histories: MarketHistory[]) {
  for (const history of histories) {
    const { symbol } = history.instrument;
    if (history.missingDayCount > 0) {
      const named = history.missingDays.slice(0, 10).join(', ');
      const more =
        history.missingDayCount - Math.min(10, history.missingDays.length);
      note(
        `${symbol}: ${history.missingDayCount} trading day(s) have no stored price: ${named}${more > 0 ? ` and ${more} more` : ''}.`,
      );
    }
    if (history.storedOnly) {
      note(
        `${symbol}: stored prices, through ${history.through}; nothing was fetched.`,
      );
    } else if (history.stale) {
      note(
        `${symbol}: the provider could not be asked; stored prices, through ${history.through}.`,
      );
    }
  }
}

export function registerMarketCommand(program: Command) {
  const market = program
    .command('market')
    .description(
      'Public prices of US stocks, ETFs and mutual funds, kept on the server. Works with a read-only key, which reads only what is stored.',
    );

  market
    .command('history <tickers...>')
    .description(
      'Daily, weekly or monthly prices of tickers, with missing days on standard error. With a login, a ticker is brought up to date first; its first time, its whole history is fetched.',
    )
    .option('--from <date>', 'First day (YYYY-MM-DD)', value =>
      parseDay(value, '--from'),
    )
    .option('--to <date>', 'Last day (YYYY-MM-DD)', value =>
      parseDay(value, '--to'),
    )
    .addOption(
      new Option(
        '--range <range>',
        'How far back from the last stored day, without --from (default: 1y)',
      ).choices(RANGES),
    )
    .addOption(
      new Option('--interval <interval>', 'One row a day, week or month')
        .choices(INTERVALS)
        .default('daily'),
    )
    .option(
      '--fields <fields>',
      `Columns, comma-separated: ${FIELDS.join(', ')} (default: all)`,
      parseFields,
    )
    .option('--stored', 'Read only what is stored; fetch nothing', false)
    .option(
      '--summary',
      'One row a ticker: returns, largest fall, highest and lowest close',
      false,
    )
    .action(async (tickers: string[], options: HistoryOptions) => {
      const symbols = [...new Set(tickers.map(t => t.trim().toUpperCase()))];
      if (symbols.length > MAX_TICKERS) {
        throw new Error(`At most ${MAX_TICKERS} tickers at a time.`);
      }
      if (options.from && options.to && options.from > options.to) {
        throw new Error('--from is after --to.');
      }
      const opts = program.opts();
      await withConnection(
        opts,
        async (_config, engine) => {
          const histories = await readHistories(engine, symbols, options);
          const fields = options.fields ?? FIELDS;
          tellGaps(histories);
          if (options.summary) {
            printOutput(histories.map(summaryOf), opts.format);
          } else if (opts.format === 'json' || opts.format === undefined) {
            printOutput(
              histories.map(history => jsonOf(history, fields)),
              opts.format,
            );
          } else {
            printOutput(
              histories.flatMap(history => rowsOf(history, fields)),
              opts.format,
            );
          }
        },
        { mutates: false, skipBudget: true },
      );
    });

  market
    .command('search <words...>')
    .description(
      'Find a ticker by its letters or name. With a read-only key, only tickers already stored are searched.',
    )
    .action(async (words: string[]) => {
      const query = words.join(' ').trim();
      const opts = program.opts();
      await withConnection(
        opts,
        async (_config, engine) => {
          const result = await engine.send('market-data-search', { query });
          if ('error' in result) {
            throw new Error(explainRefusal(query, result.error));
          }
          if (result.data.source === 'stored') {
            note('Only tickers already stored on the server were searched.');
          }
          printOutput(
            result.data.instruments.map(instrument => ({
              ticker: instrument.symbol,
              name: instrument.name,
              type: instrument.assetType,
              exchange: instrument.exchange,
              active: instrument.isActive,
            })),
            opts.format,
          );
        },
        { mutates: false, skipBudget: true },
      );
    });

  market
    .command('watchlist [name]')
    .description(
      "The person's watchlists: one row a ticker, with its list, target price and note. Name a list to read only that one. Works with a read-only key. Prices are not included: read them with `market history`.",
    )
    .action(async (name: string | undefined) => {
      const opts = program.opts();
      await withConnection(
        opts,
        async (_config, engine) => {
          const result = await engine.send('watchlists-get');
          if ('error' in result) {
            throw new Error(explainRefusal('watchlists', result.error));
          }
          const rows = watchlistRowsOf(result.data, name);
          if (name && rows.length === 0) {
            const names = result.data.map(list => list.name).join(', ');
            note(
              result.data.some(
                list => list.name.toLowerCase() === name.toLowerCase(),
              )
                ? `${name} has no tickers.`
                : `No list is named ${name}. The lists: ${names || 'none'}.`,
            );
          }
          printOutput(rows, opts.format);
        },
        { mutates: false, skipBudget: true },
      );
    });

  market
    .command('orders [ticker]')
    .description(
      "The person's trade log: orders they placed at their broker, logged by hand in Big Money, the one logged last first. Name a ticker to read only its orders. Works with a read-only key. Big Money never places an order.",
    )
    .action(async (ticker: string | undefined) => {
      const opts = program.opts();
      await withConnection(
        opts,
        async (_config, engine) => {
          const result = await engine.send('trade-orders-get');
          if ('error' in result) {
            throw new Error(explainRefusal('trade orders', result.error));
          }
          const rows = orderRowsOf(result.data, ticker);
          if (rows.length === 0) {
            note(
              ticker
                ? `No order for ${ticker.toUpperCase()} is logged.`
                : 'No order is logged.',
            );
          }
          printOutput(rows, opts.format);
        },
        { mutates: false, skipBudget: true },
      );
    });
}
